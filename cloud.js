// Nova Studio - cloud builds on GitHub Actions (free Mac and Linux machines).
// The project is uploaded to a private repo "nova-<name>" with the GitHub API (no git needed),
// a workflow builds .ipa / .apk / Mac app, and the result is downloaded into build/cloud.
const fs = require('fs');
const path = require('path');
const { safeStorage } = require('electron');
const { readZip, listFiles } = require('./pack');

let ctx = null;      // { app, net, send }
let cancelled = false;
const API = 'https://api.github.com';

function tokenFile() { return path.join(ctx.app.getPath('userData'), 'github.token'); }
function readToken() {
  try {
    const raw = fs.readFileSync(tokenFile());
    return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(raw) : raw.toString('utf8');
  } catch { return null; }
}
function writeToken(t) {
  const data = safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(t) : Buffer.from(t, 'utf8');
  fs.writeFileSync(tokenFile(), data);
}

async function gh(method, url, body, token = readToken()) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 45000);
  let r;
  try {
  r = await ctx.net.fetch(url.startsWith('http') ? url : API + url, {
    method, signal: ac.signal,
    headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'Nova-Studio', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  } catch (e) {
    throw new Error(e.name === 'AbortError' ? 'GitHub did not answer in time (' + method + ' ' + url.split('?')[0] + ')' : 'Network problem: ' + e.message);
  } finally { clearTimeout(timer); }
  const text = await r.text();
  let json = null; try { json = text ? JSON.parse(text) : null; } catch {}
  if (!r.ok) {
    const err = new Error((json && json.message) || ('GitHub said HTTP ' + r.status));
    err.status = r.status; err.scopes = r.headers.get('x-oauth-scopes'); throw err;
  }
  return json;
}
// GitHub answers with a redirect to a storage server: follow it WITHOUT sending the token there.
function downloadArtifact(url, withAuth = true, hops = 0) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith('https:') ? require('https') : require('http');
    const headers = { 'User-Agent': 'Nova-Studio' };
    if (withAuth) { headers.Authorization = 'Bearer ' + readToken(); headers.Accept = 'application/vnd.github+json'; }
    const req = lib.get(url, { headers, timeout: 120000 }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        if (hops > 5) return reject(new Error('Too many redirects'));
        const next = new URL(res.headers.location, url).toString();
        return resolve(downloadArtifact(next, false, hops + 1));
      }
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, arrayBuffer: async () => buf });
      });
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('Download timed out')));
    req.on('error', reject);
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (m) => ctx.send(m);

// ---------- workflow
function slugOf(name) { return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'app'; }
function appIdOf(name) { const s = name.toLowerCase().replace(/[^a-z0-9]/g, '') || 'app'; return 'com.novastudio.' + (/^[a-z]/.test(s) ? s : 'app' + s); }

function workflow(kind, targets, name, appCfg = {}) {
  const jobs = [];
  const appId = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(appCfg.id || '') ? appCfg.id : appIdOf(name);
  const version = /^\d+(\.\d+){0,3}$/.test(appCfg.version || '') ? appCfg.version : '1.0';
  const icon = /^[\w ./-]+\.png$/i.test(appCfg.icon || '') && !String(appCfg.icon).includes('..') ? appCfg.icon : '';
  const env = `    env:\n      APP_NAME: ${JSON.stringify(name)}\n      APP_ID: ${appId}\n      APP_FILE: ${JSON.stringify(slugOf(name))}\n      APP_VERSION: ${JSON.stringify(version)}\n      APP_ICON: ${JSON.stringify(icon)}\n`;
  const webPrep = (plat) => `      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - name: Prepare app shell
        run: |
          mkdir -p "$RUNNER_TEMP/app/www"
          rsync -a --exclude .git --exclude .github --exclude build --exclude node_modules ./ "$RUNNER_TEMP/app/www/"
          cd "$RUNNER_TEMP/app"
          npm init -y > /dev/null
          npm i @capacitor/core@6 @capacitor/cli@6 @capacitor/${plat}@6
          npx cap init "$APP_NAME" "$APP_ID" --web-dir www
          # keep the page below the iPhone status bar, like Safari and the Nova preview
          if [ -f capacitor.config.json ]; then node -e "const fs=require('fs');const c=JSON.parse(fs.readFileSync('capacitor.config.json'));c.ios=Object.assign({},c.ios,{contentInset:'always'});fs.writeFileSync('capacitor.config.json',JSON.stringify(c,null,2))"; fi
          npx cap add ${plat}
          if [ -n "$APP_ICON" ] && [ -f "www/$APP_ICON" ]; then
            mkdir -p assets && cp "www/$APP_ICON" assets/logo.png
            npm i -D @capacitor/assets
            npx capacitor-assets generate --${plat} --iconBackgroundColor '#ffffff' --splashBackgroundColor '#10131f'
          fi
          ${plat === 'android'
    ? `sed -i "s/versionName \\"1.0\\"/versionName \\"$APP_VERSION\\"/" android/app/build.gradle`
    : `sed -i '' "s/MARKETING_VERSION = 1.0;/MARKETING_VERSION = $APP_VERSION;/g" ios/App/App.xcodeproj/project.pbxproj`}
          npx cap sync ${plat}
`;
  if (targets.includes('apk')) {
    jobs.push(kind === 'flutter' ? `  android:
    runs-on: ubuntu-latest
${env}    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: 17
      - uses: subosito/flutter-action@v2
        with:
          channel: stable
      - run: flutter build apk --release
      - run: cp build/app/outputs/flutter-apk/app-release.apk "$APP_FILE.apk"
      - uses: actions/upload-artifact@v4
        with:
          name: android
          path: "*.apk"
` : `  android:
    runs-on: ubuntu-latest
${env}    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: 17
${webPrep('android')}      - name: Build APK
        run: |
          cd "$RUNNER_TEMP/app/android"
          chmod +x gradlew
          ./gradlew assembleDebug --no-daemon
          cp app/build/outputs/apk/debug/app-debug.apk "$GITHUB_WORKSPACE/$APP_FILE.apk"
      - uses: actions/upload-artifact@v4
        with:
          name: android
          path: "*.apk"
`);
  }
  if (targets.includes('ipa')) {
    jobs.push(kind === 'flutter' ? `  ios:
    runs-on: macos-latest
${env}    steps:
      - uses: actions/checkout@v4
      - uses: subosito/flutter-action@v2
        with:
          channel: stable
      - run: flutter build ios --release --no-codesign
      - name: Make .ipa
        run: |
          mkdir Payload
          cp -R build/ios/iphoneos/Runner.app Payload/
          zip -qry "$APP_FILE.ipa" Payload
      - uses: actions/upload-artifact@v4
        with:
          name: iphone
          path: "*.ipa"
` : `  ios:
    runs-on: macos-latest
${env}    steps:
      - uses: actions/checkout@v4
${webPrep('ios')}      - name: Build iPhone app
        run: |
          cd "$RUNNER_TEMP/app/ios/App"
          xcodebuild -workspace App.xcworkspace -scheme App -configuration Release -sdk iphoneos -derivedDataPath out CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY="" build
          mkdir Payload
          cp -R out/Build/Products/Release-iphoneos/App.app Payload/
          zip -qry "$GITHUB_WORKSPACE/$APP_FILE.ipa" Payload
      - uses: actions/upload-artifact@v4
        with:
          name: iphone
          path: "*.ipa"
`);
  }
  if (targets.includes('mac') && kind === 'flutter') {
    jobs.push(`  macos:
    runs-on: macos-latest
${env}    steps:
      - uses: actions/checkout@v4
      - uses: subosito/flutter-action@v2
        with:
          channel: stable
      - run: flutter build macos --release
      - run: cd build/macos/Build/Products/Release && ditto -c -k --keepParent *.app "$GITHUB_WORKSPACE/$APP_FILE-macOS.zip"
      - uses: actions/upload-artifact@v4
        with:
          name: macos
          path: "*-macOS.zip"
`);
  }
  return `name: Nova Studio build
on:
  push:
    branches: [main]
  workflow_dispatch:
jobs:
${jobs.join('')}`;
}

// ---------- public api
module.exports = {
  init(c) { ctx = c; },
  async status() {
    const t = readToken();
    if (!t) return { connected: false };
    try { const u = await gh('GET', '/user', null, t); return { connected: true, login: u.login }; }
    catch (e) { return { connected: false, error: e.message }; }
  },
  async setToken(t) {
    t = String(t || '').trim();
    if (!t) return { error: 'Paste a token first.' };
    try {
      const u = await gh('GET', '/user', null, t);
      writeToken(t);
      return { ok: true, login: u.login };
    } catch (e) { return { error: e.status === 401 ? 'GitHub did not accept this token.' : e.message }; }
  },
  logout() { try { fs.rmSync(tokenFile(), { force: true }); } catch {} return { ok: true }; },
  cancel() { cancelled = true; return true; },
  workflow,

  /** Publish a project to GitHub: repo (public or private), all files as one commit, optional release with files.
   *  opts: { projectDir, repo, isPublic, description, skip: [names], release: { tag, title, notes, files: [absolute paths] } } */
  async publish(opts) {
    try {
      const me = await gh('GET', '/user');
      const repoName = slugOf(opts.repo || 'my-app');
      const full = me.login + '/' + repoName;
      let repo;
      try {
        repo = await gh('GET', `/repos/${full}`);
        if (repo.private === !!opts.isPublic) {
          log('Changing visibility to ' + (opts.isPublic ? 'public' : 'private') + '…\n');
          repo = await gh('PATCH', `/repos/${full}`, { private: !opts.isPublic });
        }
        if (opts.description && repo.description !== opts.description) await gh('PATCH', `/repos/${full}`, { description: opts.description });
      } catch (e) {
        if (e.status !== 404) throw e;
        log('Creating ' + (opts.isPublic ? 'public' : 'private') + ' repository ' + full + '…\n');
        repo = await gh('POST', '/user/repos', { name: repoName, private: !opts.isPublic, auto_init: true, description: opts.description || 'Made with Nova Studio' });
        await sleep(2500);
      }
      const branch = repo.default_branch || 'main';
      const skip = new Set(['build', 'node_modules', '.git', '.dart_tool', '.idea', '.gradle', 'dist', 'out', ...(opts.skip || [])]);
      const files = listFiles(opts.projectDir, '', skip);
      log('Uploading ' + files.length + ' files…\n');
      const tree = [];
      for (const rel of files) {
        const buf = fs.readFileSync(path.join(opts.projectDir, ...rel.split('/')));
        if (buf.length > 50 * 1024 * 1024) { log('  skipped (bigger than 50 MB, add it to a release instead): ' + rel + '\n'); continue; }
        const b = await gh('POST', `/repos/${full}/git/blobs`, { content: buf.toString('base64'), encoding: 'base64' });
        tree.push({ path: rel, mode: '100644', type: 'blob', sha: b.sha });
      }
      const ref = await gh('GET', `/repos/${full}/git/ref/heads/${branch}`);
      const t = await gh('POST', `/repos/${full}/git/trees`, { tree });
      const c = await gh('POST', `/repos/${full}/git/commits`, { message: opts.message || 'Publish from Nova Studio', tree: t.sha, parents: [ref.object.sha] });
      await gh('PATCH', `/repos/${full}/git/refs/heads/${branch}`, { sha: c.sha, force: true });
      log('  ✓ Code uploaded: ' + repo.html_url + '\n');
      const out = { ok: true, url: repo.html_url, full };
      const rel = opts.release;
      if (rel && rel.tag) {
        const tag = String(rel.tag).replace(/[^\w.-]/g, '');
        let release;
        try { release = await gh('GET', `/repos/${full}/releases/tags/${tag}`); log('Updating release ' + tag + '…\n'); }
        catch (e) {
          if (e.status !== 404) throw e;
          log('Creating release ' + tag + '…\n');
          release = await gh('POST', `/repos/${full}/releases`, { tag_name: tag, target_commitish: branch, name: rel.title || tag, body: rel.notes || '', draft: false, prerelease: false });
        }
        if (rel.notes || rel.title) release = await gh('PATCH', `/repos/${full}/releases/${release.id}`, { name: rel.title || release.name, body: rel.notes || release.body });
        out.assets = [];
        for (const f of rel.files || []) {
          const name = path.basename(f).replace(/[^\w.-]+/g, '.');
          const old = (release.assets || []).find((a) => a.name === name);
          if (old) await gh('DELETE', `/repos/${full}/releases/assets/${old.id}`);
          const size = fs.statSync(f).size;
          log('Uploading ' + path.basename(f) + ' (' + Math.round(size / 1048576) + ' MB)…\n');
          const up = await ctx.net.fetch(`https://uploads.github.com/repos/${full}/releases/${release.id}/assets?name=${encodeURIComponent(name)}`, {
            method: 'POST',
            headers: { Authorization: 'Bearer ' + readToken(), Accept: 'application/vnd.github+json', 'Content-Type': 'application/octet-stream', 'User-Agent': 'Nova-Studio' },
            body: fs.readFileSync(f)
          });
          const j = await up.json().catch(() => ({}));
          if (!up.ok) throw new Error('Upload of ' + name + ' failed: ' + (j.message || up.status));
          log('  ✓ ' + j.browser_download_url + '\n');
          out.assets.push(j.browser_download_url);
        }
        out.release = release.html_url;
      }
      return out;
    } catch (e) { return { error: e.message }; }
  },

  /** opts: { projectDir, name, kind: 'web'|'flutter', targets: ['ipa'|'apk'|'mac'] } */
  async build(opts) {
    cancelled = false;
    try {
      const { projectDir, kind } = opts;
      const name = (opts.name || 'MyApp').replace(/[^A-Za-z0-9 _-]/g, '').trim() || 'MyApp';
      const targets = opts.targets;
      const appCfg = opts.app || {};
      const me = await gh('GET', '/user');
      const repoName = 'nova-' + slugOf(opts.repo || name);
      const full = me.login + '/' + repoName;
      // 1) repo
      let repo;
      try { repo = await gh('GET', `/repos/${full}`); }
      catch (e) {
        if (e.status !== 404) throw e;
        log('Creating private repository ' + full + '…\n');
        repo = await gh('POST', '/user/repos', { name: repoName, private: true, auto_init: true, description: 'Built with Nova Studio' });
        await sleep(2500);
      }
      const branch = repo.default_branch || 'main';
      // 2) upload files as one commit
      const files = listFiles(projectDir, '', new Set(['build', 'node_modules', '.git', '.dart_tool', '.idea', '.gradle']));
      log('Uploading ' + files.length + ' files…\n');
      const tree = [];
      for (const rel of files) {
        if (cancelled) throw new Error('Cancelled');
        const buf = fs.readFileSync(path.join(projectDir, ...rel.split('/')));
        if (buf.length > 50 * 1024 * 1024) { log('  skipped (too big): ' + rel + '\n'); continue; }
        const b = await gh('POST', `/repos/${full}/git/blobs`, { content: buf.toString('base64'), encoding: 'base64' });
        tree.push({ path: rel, mode: '100644', type: 'blob', sha: b.sha });
      }
      const wf = workflow(kind, targets, name, appCfg).replace(/\bbranches: \[main\]/, `branches: [${branch}]`);
      const wb = await gh('POST', `/repos/${full}/git/blobs`, { content: Buffer.from(wf).toString('base64'), encoding: 'base64' });
      tree.push({ path: '.github/workflows/nova.yml', mode: '100644', type: 'blob', sha: wb.sha });
      const ref = await gh('GET', `/repos/${full}/git/ref/heads/${branch}`);
      const t = await gh('POST', `/repos/${full}/git/trees`, { tree });
      const c = await gh('POST', `/repos/${full}/git/commits`, { message: 'Nova Studio build ' + new Date().toISOString(), tree: t.sha, parents: [ref.object.sha] });
      try { await gh('PATCH', `/repos/${full}/git/refs/heads/${branch}`, { sha: c.sha, force: true }); }
      catch (e) {
        if (/workflow/i.test(e.message)) throw new Error('Your token needs the "workflow" permission. Make a new token with repo + workflow.');
        throw e;
      }
      // 3) wait for the run (start it ourselves if the push did not)
      log('Waiting for GitHub to start the build…\n');
      const started = Date.now() - 15000;
      const findRun = async () => {
        const r = await gh('GET', `/repos/${full}/actions/runs?per_page=20`);
        return (r.workflow_runs || []).find((x) => x.head_sha === c.sha || Date.parse(x.created_at) >= started) || null;
      };
      let run = null, dispatched = false;
      for (let i = 0; i < 48 && !run; i++) {
        if (cancelled) throw new Error('Cancelled');
        await sleep(5000);
        try { run = await findRun(); } catch (e) { log('  (' + e.message + ')\n'); }
        if (!run && i % 6 === 5) log('  still waiting… ' + Math.round((i + 1) * 5) + ' s\n');
        if (!run && !dispatched && i >= 4) {
          dispatched = true;
          try {
            await gh('POST', `/repos/${full}/actions/workflows/nova.yml/dispatches`, { ref: branch });
            log('  Asked GitHub to start the build…\n');
          } catch (e) { log('  Could not start it by hand: ' + e.message + '\n'); }
        }
      }
      if (!run) {
        let why = '';
        try {
          const perm = await gh('GET', `/repos/${full}/actions/permissions`);
          if (!perm.enabled) why = ' GitHub Actions are turned off for this repository.';
        } catch (e) { why = ' (' + e.message + ')'; }
        try {
          const wfs = await gh('GET', `/repos/${full}/actions/workflows`);
          if (!wfs.total_count) why += ' GitHub did not register the build file yet.';
        } catch {}
        throw new Error('GitHub did not start the build.' + why + ' Check https://github.com/' + full + '/actions');
      }
      log('Building on GitHub (Mac/Linux machines). This usually takes 5–15 minutes.\n  Watch it live: ' + run.html_url + '\n');
      let lastLine = '';
      const t0 = Date.now();
      const outDir = path.join(projectDir, 'build', 'cloud');
      fs.mkdirSync(outDir, { recursive: true });
      const saved = [];
      const got = new Set();
      const warnedQueue = new Set();
      const grab = async () => {
        const arts = await gh('GET', `/repos/${full}/actions/runs/${run.id}/artifacts`);
        for (const a of arts.artifacts || []) {
          if (got.has(a.id) || a.expired) continue;
          got.add(a.id);
          log('Downloading ' + a.name + '…\n');
          const r = await downloadArtifact(a.archive_download_url);
          if (!r.ok) { got.delete(a.id); log('  download failed: HTTP ' + r.status + '\n'); continue; }
          const zip = readZip(Buffer.from(await r.arrayBuffer()));
          for (const e of zip.entries) {
            if (e.dir) continue;
            const dest = path.join(outDir, path.basename(e.name));
            fs.writeFileSync(dest, zip.data(e));
            saved.push(dest);
            log('  ✓ ' + dest + '\n');
            if (ctx.onFile) ctx.onFile(dest);
          }
        }
      };
      for (;;) {
        if (cancelled) { try { await gh('POST', `/repos/${full}/actions/runs/${run.id}/cancel`); } catch {} break; }
        await sleep(10000);
        try {
          run = await gh('GET', `/repos/${full}/actions/runs/${run.id}`);
          const jobs = await gh('GET', `/repos/${full}/actions/runs/${run.id}/jobs`);
          const mins = Math.round((Date.now() - t0) / 60000);
          const line = jobs.jobs.map((j) => {
            const step = (j.steps || []).find((st) => st.status === 'in_progress');
            if (j.status === 'queued' && mins >= 8 && !warnedQueue.has(j.name)) {
              warnedQueue.add(j.name);
              log('  ' + j.name + ' is still waiting for a free ' + (/ios|mac/i.test(j.name) ? 'Mac' : 'Linux') + ' machine at GitHub. This can take a while.\n');
            }
            return j.name + ': ' + (j.status === 'completed' ? j.conclusion : (step ? step.name : j.status));
          }).join('  ·  ');
          if (line !== lastLine) { lastLine = line; log('  [' + mins + ' min] ' + line + '\n'); }
          if (jobs.jobs.some((j) => j.status === 'completed' && j.conclusion === 'success')) await grab();
        } catch (e) { log('  (' + e.message + ')\n'); }
        if (run.status === 'completed') break;
      }
      try { await grab(); } catch (e) { log('  (' + e.message + ')\n'); }
      if (cancelled && !saved.length) throw new Error('Cancelled');
      if (!saved.length) throw new Error('The cloud build failed (' + run.conclusion + '). Open ' + run.html_url + ' to see why.');
      if (run.conclusion !== 'success') log('Part of the build did not finish (' + (run.conclusion || 'cancelled') + '). Details: ' + run.html_url + '\n');
      return { ok: true, files: saved, dir: outDir, url: run.html_url, partial: run.conclusion !== 'success' };
    } catch (e) {
      return { error: e.message };
    }
  }
};
