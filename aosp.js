// Nova Studio - "Android OS" projects: your own Android (AOSP) for the Android emulator.
// Nova keeps the project small (settings + your files). The huge Android source lives on a Linux disk
// (~/nova-aosp, or inside WSL on Windows) and is shared by all your Android OS projects.
const fs = require('fs');
const path = require('path');
const os = require('os');
const zlib = require('zlib');
const { execFile, spawn } = require('child_process');

const WIN = process.platform === 'win32';

// ---------------- tiny zip writer (boot animations must be stored, not compressed)
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(buf) { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function storedZip(entries) {
  const parts = [], central = [];
  let off = 0;
  for (const { name, data } of entries) {
    const nb = Buffer.from(name, 'utf8'), crc = crc32(data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(10, 4); lh.writeUInt16LE(0, 6); lh.writeUInt16LE(0, 8);
    lh.writeUInt16LE(0, 10); lh.writeUInt16LE(0x21, 12); lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(nb.length, 26); lh.writeUInt16LE(0, 28);
    parts.push(lh, nb, data);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(10, 6); ch.writeUInt16LE(0, 8); ch.writeUInt16LE(0, 10);
    ch.writeUInt16LE(0, 12); ch.writeUInt16LE(0x21, 14); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(data.length, 24);
    ch.writeUInt16LE(nb.length, 28); ch.writeUInt32LE(off, 42);
    central.push(ch, nb);
    off += 30 + nb.length + data.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cd, end]);
}
// reads a (stored or deflated) zip – enough for the emulator image zip
function unzipTo(file, dest) {
  const b = fs.readFileSync(file);
  let e = b.length - 22; while (e >= 0 && b.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error('Not a zip file: ' + file);
  const n = b.readUInt16LE(e + 10); let p = b.readUInt32LE(e + 16);
  for (let i = 0; i < n; i++) {
    const method = b.readUInt16LE(p + 10), csize = b.readUInt32LE(p + 20), nl = b.readUInt16LE(p + 28), xl = b.readUInt16LE(p + 30), cl = b.readUInt16LE(p + 32), lo = b.readUInt32LE(p + 42);
    const name = b.toString('utf8', p + 46, p + 46 + nl);
    p += 46 + nl + xl + cl;
    const out = path.join(dest, name);
    if (!out.startsWith(path.resolve(dest))) continue; // no escaping the folder
    if (name.endsWith('/')) { fs.mkdirSync(out, { recursive: true }); continue; }
    const ds = lo + 30 + b.readUInt16LE(lo + 26) + b.readUInt16LE(lo + 28);
    const raw = b.subarray(ds, ds + csize);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, method === 8 ? zlib.inflateRawSync(raw) : raw);
  }
}

const slugify = (s) => (String(s || 'novaos').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '').slice(0, 24) || 'novaos');
const mkEsc = (s) => String(s || '').replace(/[\\$#"\n\r]/g, '').trim();

function defaultConfig(name) {
  return {
    name, slug: slugify(name), version: '1.0', brand: name, model: name + ' Phone', manufacturer: name,
    language: 'lt-LT', timezone: 'Europe/Vilnius', accent: '#5ee6c8', background: '#05070a',
    bootText: name, apps: [], branch: 'android-latest-release',
  };
}

const README = (name) => `# ${name} – your own Android

This is a **Nova Studio Android OS project**. It builds a real Android (AOSP) with your name,
wallpaper, boot animation, language and apps, and runs it in the Android emulator.

## How it works
1. Change the settings in Nova Studio (**Android OS settings**) or in \`nova-os.json\`.
2. Press **Build**. Nova downloads the Android source once (~100 GB) and builds it.
3. Press **Run**: your Android starts in the emulator.

## What you need
- **Linux** (Ubuntu/Debian) – on Windows Nova Studio uses **WSL** (Ubuntu).
- **16 GB RAM** minimum (32–64 GB recommended).
- **300–400 GB** free disk space.
- The first build takes **3–8 hours**. Later builds take minutes to an hour.

## Files
- \`nova-os.json\` – your OS settings
- \`device/\` – made by Nova from the settings (Android build files, wallpaper, boot animation, apps)
- \`scripts/build.sh\` – the build (you can also run it yourself on any Linux machine)
- \`build/android-os/\` – the finished emulator image and the build log
`;

const BUILD_SH = fs.readFileSync(path.join(__dirname, 'aosp-build.sh'), 'utf8');

module.exports = function setupAosp({ app, ipcMain }) {
  const run = (cmd, args, opts = {}) => new Promise((res) => {
    execFile(cmd, args, { windowsHide: true, timeout: opts.timeout || 30000, encoding: 'buffer', maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      const dec = (b) => { if (!b || !b.length) return ''; const s = b.includes(0) ? b.toString('utf16le') : b.toString('utf8'); return s.replace(/\0/g, '').trim(); };
      res({ ok: !err, code: err ? err.code : 0, out: dec(stdout), err: dec(stderr) });
    });
  });
  const wsl = (script, timeout) => run('wsl.exe', ['-e', 'bash', '-lc', script], { timeout });

  async function check() {
    const r = { platform: process.platform, problems: [], warnings: [], canBuild: false, where: '' };
    if (process.platform === 'darwin') { r.problems.push('Android (AOSP) cannot be built on a Mac. Use a Linux computer or Windows with WSL.'); return r; }
    let ram, cores, free, distro = null;
    if (WIN) {
      const l = await run('wsl.exe', ['-l', '-q']);
      const list = l.ok ? l.out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean) : [];
      r.wsl = { installed: l.ok, distros: list };
      if (!l.ok) { r.problems.push('WSL (Linux inside Windows) is not installed.'); r.fix = 'wsl'; return r; }
      distro = list.find((d) => /ubuntu|debian/i.test(d));
      if (!distro) { r.problems.push('WSL has no Ubuntu yet.'); r.fix = 'ubuntu'; return r; }
      const info = await wsl('awk \'/MemTotal/{printf "%d ", ($2/1048576)+0.5}\' /proc/meminfo; nproc; mkdir -p "${NOVA_AOSP_DIR:-$HOME/nova-aosp}"; df -BG --output=avail "${NOVA_AOSP_DIR:-$HOME/nova-aosp}" | tail -1 | tr -dc 0-9', 60000);
      const [a, b, c] = info.out.split(/\s+/).map(Number);
      ram = a; cores = b; free = c;
      r.where = 'WSL (' + distro + ')';
      const hostRam = Math.round(os.totalmem() / 1073741824);
      if (ram && hostRam > ram + 2) r.warnings.push(`WSL may use only ${ram} of your ${hostRam} GB. Nova can raise this (.wslconfig).`), (r.fixRam = hostRam);
    } else {
      ram = Math.round(os.totalmem() / 1073741824); cores = os.cpus().length;
      const home = path.join(os.homedir(), 'nova-aosp');
      try { fs.mkdirSync(home, { recursive: true }); const s = fs.statfsSync(home); free = Math.floor((s.bavail * s.bsize) / 1073741824); } catch { free = null; }
      r.where = 'this computer (' + os.homedir() + '/nova-aosp)';
    }
    Object.assign(r, { ramGB: ram, cores, freeGB: free });
    if (!ram || ram < 14) r.problems.push(`Memory: ${ram || '?'} GB – Android needs at least 16 GB (32–64 GB recommended).`);
    else if (ram < 30) r.warnings.push(`Memory: ${ram} GB – it works but the first build can take 8+ hours.`);
    if (free == null || free < 250) r.problems.push(`Free space: ${free ?? '?'} GB – about 300–400 GB is needed for the Android source and build.`);
    if (cores && cores < 4) r.warnings.push(`Only ${cores} CPU cores – the build will be very slow.`);
    r.canBuild = r.problems.length === 0;
    return r;
  }

  function create(parent, name) {
    const dir = path.join(parent, name);
    if (fs.existsSync(dir)) return { error: 'A folder with this name already exists.' };
    fs.mkdirSync(path.join(dir, 'scripts'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'apps'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'nova-os.json'), JSON.stringify(defaultConfig(name), null, 2) + '\n');
    fs.writeFileSync(path.join(dir, 'README.md'), README(name));
    fs.writeFileSync(path.join(dir, 'scripts', 'build.sh'), BUILD_SH, { mode: 0o755 });
    fs.writeFileSync(path.join(dir, 'apps', 'Put your .apk files here.txt'), 'Apps (.apk) in this folder can be added to your Android in Android OS settings.\n');
    fs.writeFileSync(path.join(dir, '.gitignore'), 'build/\n');
    return { dir };
  }

  // Writes device/ from nova-os.json + the pictures made by the app (wallpaper, boot animation frames).
  function generate(dir, assets = {}) {
    const cfgFile = path.join(dir, 'nova-os.json');
    const c = { ...defaultConfig(path.basename(dir)), ...JSON.parse(fs.readFileSync(cfgFile, 'utf8')) };
    c.slug = slugify(c.slug || c.name);
    fs.writeFileSync(cfgFile, JSON.stringify(c, null, 2) + '\n');
    // keep the build script up to date with this Nova version
    fs.mkdirSync(path.join(dir, 'scripts'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'scripts', 'build.sh'), BUILD_SH, { mode: 0o755 });
    const dev = path.join(dir, 'device');
    fs.rmSync(dev, { recursive: true, force: true });
    fs.mkdirSync(dev, { recursive: true });
    const D = `device/nova/${c.slug}`;
    const apps = (c.apps || []).filter((a) => a && a.file && fs.existsSync(path.isAbsolute(a.file) ? a.file : path.join(dir, a.file)));
    const appMods = apps.map((a, i) => ({ ...a, mod: 'NovaApp' + (i + 1) + '_' + slugify(a.name || path.basename(a.file, '.apk')), src: path.isAbsolute(a.file) ? a.file : path.join(dir, a.file) }));
    const props = [
      `persist.sys.timezone=${mkEsc(c.timezone)}`, `ro.product.locale=${mkEsc(c.language)}`,
      `ro.nova.os.name=${mkEsc(c.name).replace(/\s/g, '_')}`, `ro.nova.os.version=${mkEsc(c.version)}`,
    ];
    fs.writeFileSync(path.join(dev, 'AndroidProducts.mk'), `# Made by Nova Studio\nPRODUCT_MAKEFILES := $(LOCAL_DIR)/nova_${c.slug}.mk\n`);
    fs.writeFileSync(path.join(dev, `nova_${c.slug}.mk`), [
      '# Made by Nova Studio from nova-os.json – change the settings in Nova, not here.',
      '$(call inherit-product, @BASE_MK@)',
      '',
      `PRODUCT_NAME := nova_${c.slug}`,
      `PRODUCT_BRAND := ${mkEsc(c.brand)}`,
      `PRODUCT_MODEL := ${mkEsc(c.model)}`,
      `PRODUCT_MANUFACTURER := ${mkEsc(c.manufacturer)}`,
      '',
      `PRODUCT_PACKAGE_OVERLAYS := ${D}/overlay $(PRODUCT_PACKAGE_OVERLAYS)`,
      assets.boot && assets.boot.frames && assets.boot.frames.length ? `PRODUCT_COPY_FILES += ${D}/media/bootanimation.zip:$(TARGET_COPY_OUT_PRODUCT)/media/bootanimation.zip` : '# default boot animation',
      `PRODUCT_PRODUCT_PROPERTIES += \\\n    ${props.join(' \\\n    ')}`,
      appMods.length ? `PRODUCT_PACKAGES += ${appMods.map((a) => a.mod).join(' ')}` : '# no extra apps',
      '',
    ].join('\n'));
    // wallpaper
    if (assets.wallpaper) {
      const wp = path.join(dev, 'overlay', 'frameworks', 'base', 'core', 'res', 'res', 'drawable-nodpi');
      fs.mkdirSync(wp, { recursive: true });
      fs.writeFileSync(path.join(wp, 'default_wallpaper.png'), Buffer.from(assets.wallpaper, 'base64'));
      fs.copyFileSync(path.join(wp, 'default_wallpaper.png'), path.join(dir, 'wallpaper-preview.png'));
    }
    // accent colour for the system (Material You seed) – used by the launcher and quick settings
    const values = path.join(dev, 'overlay', 'frameworks', 'base', 'core', 'res', 'res', 'values');
    fs.mkdirSync(values, { recursive: true });
    fs.writeFileSync(path.join(values, 'nova.xml'), `<?xml version="1.0" encoding="utf-8"?>\n<!-- Made by Nova Studio -->\n<resources>\n    <color name="system_accent1_500">${/^#[0-9a-f]{6}$/i.test(c.accent) ? c.accent : '#5ee6c8'}</color>\n</resources>\n`);
    // boot animation
    fs.mkdirSync(path.join(dev, 'media'), { recursive: true });
    if (assets.boot && assets.boot.frames && assets.boot.frames.length) {
      const { w, h, fps, frames } = assets.boot;
      const entries = [{ name: 'desc.txt', data: Buffer.from(`${w} ${h} ${fps}\np 0 0 part0\n`) }];
      frames.forEach((f, i) => entries.push({ name: `part0/${String(i).padStart(5, '0')}.png`, data: Buffer.from(f, 'base64') }));
      fs.writeFileSync(path.join(dev, 'media', 'bootanimation.zip'), storedZip(entries));
    }
    // preinstalled apps
    if (appMods.length) {
      const ad = path.join(dev, 'apps');
      fs.mkdirSync(ad, { recursive: true });
      const bp = ['// Made by Nova Studio'];
      for (const a of appMods) {
        const fn = a.mod + '.apk';
        fs.copyFileSync(a.src, path.join(ad, fn));
        bp.push(`android_app_import {\n    name: "${a.mod}",\n    apk: "${fn}",\n    presigned: true,\n    product_specific: true,\n    dex_preopt: { enabled: false },\n}`);
      }
      fs.writeFileSync(path.join(ad, 'Android.bp'), bp.join('\n\n') + '\n');
    }
    return { ok: true, slug: c.slug, apps: appMods.length };
  }

  // Command for Nova's terminal that runs the build (directly on Linux, through WSL on Windows).
  function buildCommand(dir) {
    if (!WIN) return `bash "${path.join(dir, 'scripts', 'build.sh')}"`;
    const p = dir.replace(/'/g, "'\\''");
    return `wsl.exe -e bash -lc "bash \\"$(wslpath -a '${p}')/scripts/build.sh\\""`;
  }

  // Unpacks the built image so the emulator can start it. Returns the folder for emulator -sysdir.
  function prepareImage(dir) {
    const c = JSON.parse(fs.readFileSync(path.join(dir, 'nova-os.json'), 'utf8'));
    const slug = slugify(c.slug || c.name);
    const zip = path.join(dir, 'build', 'android-os', slug + '-android-os.zip');
    if (!fs.existsSync(zip)) return { error: 'Build your Android first (press Build).' };
    const dest = path.join(app.getPath('userData'), 'sdk', 'nova-os', slug);
    const stamp = path.join(dest, '.stamp');
    const mt = String(fs.statSync(zip).mtimeMs);
    if (!fs.existsSync(stamp) || fs.readFileSync(stamp, 'utf8') !== mt) {
      fs.rmSync(dest, { recursive: true, force: true });
      unzipTo(zip, dest);
      fs.writeFileSync(stamp, mt);
    }
    const find = (d, depth = 0) => {
      if (fs.existsSync(path.join(d, 'system.img'))) return d;
      if (depth > 3) return null;
      for (const it of fs.readdirSync(d, { withFileTypes: true })) if (it.isDirectory()) { const r = find(path.join(d, it.name), depth + 1); if (r) return r; }
      return null;
    };
    const sys = find(dest);
    return sys ? { ok: true, sysdir: sys } : { error: 'The image zip has no system.img inside.' };
  }

  // Windows helpers: install WSL/Ubuntu, give WSL more memory, open an Ubuntu terminal
  function fixWsl(kind, ramGB) {
    if (!WIN) return { error: 'Only on Windows.' };
    if (kind === 'wsl' || kind === 'ubuntu') {
      // Opens an admin console that installs WSL + Ubuntu (Windows asks for permission; a restart may be needed).
      spawn('powershell.exe', ['-NoProfile', '-Command', 'Start-Process wsl.exe -Verb RunAs -ArgumentList "--install","-d","Ubuntu"'], { windowsHide: true, detached: true });
      return { ok: true };
    }
    if (kind === 'ram') {
      const f = path.join(os.homedir(), '.wslconfig');
      let s = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
      const mem = Math.max(8, Math.floor(ramGB * 0.85));
      if (!/^\[wsl2\]/m.test(s)) s += (s && !s.endsWith('\n') ? '\n' : '') + '[wsl2]\n';
      s = /^memory\s*=/m.test(s) ? s.replace(/^memory\s*=.*$/m, `memory=${mem}GB`) : s.replace(/^\[wsl2\]\s*$/m, `[wsl2]\nmemory=${mem}GB`);
      if (!/^swap\s*=/m.test(s)) s = s.replace(/^\[wsl2\]\s*$/m, '[wsl2]\nswap=16GB');
      fs.writeFileSync(f, s);
      spawn('wsl.exe', ['--shutdown'], { windowsHide: true });
      return { ok: true, memory: mem };
    }
    if (kind === 'terminal') {
      spawn('cmd.exe', ['/c', 'start', 'wsl.exe'], { windowsHide: true, detached: true });
      return { ok: true };
    }
    return { error: 'Unknown fix.' };
  }

  ipcMain.handle('os:check', () => check().catch((e) => ({ problems: [e.message], warnings: [] })));
  ipcMain.handle('os:create', (_e, parent, name) => { try { return create(parent, name); } catch (e) { return { error: e.message }; } });
  ipcMain.handle('os:generate', (_e, dir, assets) => { try { return generate(dir, assets); } catch (e) { return { error: e.message }; } });
  ipcMain.handle('os:buildCommand', (_e, dir) => buildCommand(dir));
  ipcMain.handle('os:prepareImage', (_e, dir) => { try { return prepareImage(dir); } catch (e) { return { error: e.message }; } });
  ipcMain.handle('os:fix', (_e, kind, ram) => { try { return fixWsl(kind, ram); } catch (e) { return { error: e.message }; } });
  ipcMain.handle('os:pickWallpaper', async (_e, dir) => {
    const { dialog, BrowserWindow } = require('electron');
    const r = await dialog.showOpenDialog(BrowserWindow.getFocusedWindow(), { title: 'Choose a wallpaper', properties: ['openFile'], filters: [{ name: 'Pictures', extensions: ['png', 'jpg', 'jpeg', 'webp'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    const ext = path.extname(r.filePaths[0]).toLowerCase().replace('jpeg', 'jpg');
    const rel = 'wallpaper' + ext;
    fs.copyFileSync(r.filePaths[0], path.join(dir, rel));
    return rel;
  });
  ipcMain.handle('os:readImage', (_e, dir, rel) => {
    try {
      const f = path.join(dir, rel);
      const mime = { '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' }[path.extname(f).toLowerCase()] || 'image/png';
      return 'data:' + mime + ';base64,' + fs.readFileSync(f).toString('base64');
    } catch { return null; }
  });
  ipcMain.handle('os:pickApks', async () => {
    const { dialog, BrowserWindow } = require('electron');
    const r = await dialog.showOpenDialog(BrowserWindow.getFocusedWindow(), { title: 'Choose Android apps (.apk)', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Android apps', extensions: ['apk'] }] });
    return r.canceled ? [] : r.filePaths;
  });
  ipcMain.handle('os:addApk', (_e, dir, file) => {
    try {
      const d = path.join(dir, 'apps'); fs.mkdirSync(d, { recursive: true });
      const dest = path.join(d, path.basename(file));
      if (path.resolve(file) !== path.resolve(dest)) fs.copyFileSync(file, dest);
      return { ok: true, file: 'apps/' + path.basename(file) };
    } catch (e) { return { error: e.message }; }
  });

  return { storedZip, unzipTo, generate, create, slugify };
};
