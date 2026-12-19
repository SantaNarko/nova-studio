// Nova Studio - main process
const { app, BrowserWindow, ipcMain, dialog, shell, net, clipboard, nativeImage, Menu } = require('electron');
const TEMPLATES = require('./templates');
const { buildArchive, appMain } = require('./pack');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');

// Some laptop GPUs stop painting big blurred backgrounds when the window is maximized.
// Users can turn GPU drawing off (settings.gpu = false); test builds force it with NOVA_NO_GPU.
try {
  const sf = path.join(app.getPath('userData'), 'settings.json');
  const st = fs.existsSync(sf) ? JSON.parse(fs.readFileSync(sf, 'utf8')) : {};
  // GPU on by default; users can turn it off in Settings if the background goes black when maximized
  const gpu = st.gpu === undefined || !st.v || st.v < 3 ? true : st.gpu;
  if (!gpu || process.env.NOVA_NO_GPU) app.disableHardwareAcceleration();
} catch {}
const SETTINGS_FILE = () => path.join(app.getPath('userData'), 'settings.json');
// Mac and Linux: apps opened from the Finder or a launcher get a short PATH, so git, node and Homebrew tools would not be found.
if (process.platform !== 'win32') {
  const extra = ['/opt/homebrew/bin', '/opt/homebrew/sbin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin', '/snap/bin', require('path').join(require('os').homedir(), '.local', 'bin')];
  const have = (process.env.PATH || '').split(':').filter(Boolean);
  process.env.PATH = [...have, ...extra.filter((d) => !have.includes(d))].join(':');
}
const DEFAULTS = {
  theme: 'Glass', glassMaterial: 'nova', v: 3, accent: '#8EA8FF', glass: 0.07, fontSize: 14, zoom: 1,
  windowButtons: process.platform === 'darwin' ? 'left' : 'right', showPreview: true, showTerminal: true, autoSave: true, minimap: true, wordWrap: false,
  device: 'iphone', recent: [], session: null, gpu: true, updateCheck: true, lastUpdateCheck: 0, publishMemory: {}
};

function loadSettings() {
  try {
    const s = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(SETTINGS_FILE(), 'utf8')) };
    if (!s.v || s.v < 2) s.glassMaterial = 'nova'; // 0.3.2: Nova glow is the new default glass
    if (!s.v || s.v < 3) { s.gpu = true; s.v = 3; }   // 0.3.5: GPU back on by default
    return s;
  } catch { return { ...DEFAULTS }; }
}
function saveSettings(s) {
  fs.mkdirSync(path.dirname(SETTINGS_FILE()), { recursive: true });
  fs.writeFileSync(SETTINGS_FILE(), JSON.stringify(s, null, 2));
}

// Acrylic glass works on Windows 11 22H2+ (build 22621)
function glassSupported() {
  if (process.platform !== 'win32') return false;
  const build = parseInt((os.release().split('.')[2]) || '0', 10);
  return build >= 22621;
}

let win;

// updates: download the new installer and install it (the start-up check itself runs in the renderer)
require('./updater')({ repo: 'Vakajank-cy/nova-studio', name: 'Nova Studio', window: () => win, auto: false, lang: () => 'en' });
const android = require('./android')({ app, ipcMain, net, getWin: () => win });
require('./aosp')({ app, ipcMain });
require('./tutor-main')({ app, ipcMain });
function createWindow() {
  const s = loadSettings();
  const useGlass = s.theme === 'Glass' && s.glassMaterial !== 'nova' && glassSupported();
  win = new BrowserWindow({
    show: false,
    width: 1440, height: 900, minWidth: 980, minHeight: 620,
    // A hidden title bar (instead of frame: false) keeps the real Windows frame, so glass survives maximize.
    ...(process.platform === 'win32' ? { titleBarStyle: 'hidden' } : { frame: false }),
    backgroundColor: useGlass ? '#00000000' : (s.theme === 'Light' ? '#dfe3ee' : '#0e1020'),
    backgroundMaterial: useGlass ? s.glassMaterial : 'none',
    icon: path.join(__dirname, 'assets', process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    title: 'Nova Studio',
    webPreferences: {
      backgroundThrottling: false,
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, webviewTag: false
    }
  });
  win.loadFile(path.join(__dirname, 'index.html'));
  win.once('ready-to-show', () => { win.webContents.setZoomFactor(s.zoom || 1); win.show(); });
  // Windows drops acrylic on frameless windows when they are maximized or restored: put it back.
  const reglass = () => {
    if (!glassOn()) return;
    setTimeout(() => { if (!win.isDestroyed()) applyMaterial(); }, 60);
  };
  win.on('maximize', () => { win.webContents.send('win:state', 'max'); reglass(); });
  win.on('unmaximize', () => { win.webContents.send('win:state', 'normal'); reglass(); });
  win.on('restore', reglass);
  win.on('enter-full-screen', reglass);
  win.on('leave-full-screen', reglass);
  win.on('closed', () => { killAll(); app.quit(); });
}

// ---- Live preview: a tiny local web server (127.0.0.1 only) serving the open project
const http = require('http');
const MIME = { html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript',
  json: 'application/json', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp',
  ico: 'image/x-icon', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', mp4: 'video/mp4', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', txt: 'text/plain' };
let previewRoot = null;
let previewPort = 0;
let liveVersion = 1;
let lanServer = null, lanPort = 0;
const LIVE_JS = `(function(){var v=null;function t(){fetch('/__nova/ver',{cache:'no-store'}).then(function(r){return r.text()}).then(function(n){if(v!==null&&n!==v)location.reload();v=n}).catch(function(){}).finally(function(){setTimeout(t,1000)})}t()})();`;
function previewHandler(req, res) {
  const fromLan = lanServer && req.socket.localPort === lanPort && req.socket.localAddress !== '127.0.0.1';
  if (!previewRoot) { res.writeHead(404); return res.end('No project open'); }
  if (req.url.startsWith('/__nova/ver')) { res.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' }); return res.end(String(liveVersion)); }
  if (req.url.startsWith('/__nova/live.js')) { res.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' }); return res.end(LIVE_JS); }
  let rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (rel.endsWith('/')) rel += 'index.html';
  const root = path.resolve(previewRoot);
  const file = path.resolve(path.join(root, rel));
  if (file !== root && !file.startsWith(root + path.sep)) { res.writeHead(403); return res.end('Forbidden'); }
  if (rel === '/__nova/inspect.js') {
    res.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' });
    return res.end(fs.readFileSync(path.join(__dirname, 'inspect-client.js')));
  }
  const inspect = !fromLan && new URL(req.url, 'http://x').searchParams.has('nova');
  const live = fromLan;
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found: ' + rel); }
    const ext = path.extname(file).slice(1).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    if ((inspect || live) && (ext === 'html' || ext === 'htm')) {
      const tagJs = live ? '<script src="/__nova/live.js"></script>' : '<script src="/__nova/inspect.js"></script>';
      let html = data.toString('utf8');
      html = /<\/body>/i.test(html) ? html.replace(/<\/body>(?![\s\S]*<\/body>)/i, tagJs + '</body>') : html + tagJs;
      return res.end(html);
    }
    res.end(data);
  });
}
const server = http.createServer(previewHandler);
ipcMain.handle('preview:root', (e, dir) => { previewRoot = dir; return previewPort; });
ipcMain.on('preview:bump', () => { liveVersion++; });

// ---- Preview on a phone over Wi-Fi (off until the user turns it on)
function lanAddresses() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      if (/vEthernet|VirtualBox|VMware|WSL|Hyper-V|docker|vbox|Loopback/i.test(name)) continue;
      out.push({ name, address: a.address });
    }
  }
  const rank = (ip) => (ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : ip.startsWith('172.') ? 2 : 3);
  return out.sort((a, b) => rank(a.address) - rank(b.address));
}
ipcMain.handle('lan:start', async () => {
  if (!lanServer) {
    lanServer = http.createServer(previewHandler);
    await new Promise((res, rej) => { lanServer.once('error', rej); lanServer.listen(0, '0.0.0.0', res); });
    lanPort = lanServer.address().port;
  }
  const ips = lanAddresses();
  if (!ips.length) return { error: 'This computer is not connected to a Wi-Fi or network.' };
  const QR = require('qrcode');
  const urls = ips.map((i) => 'http://' + i.address + ':' + lanPort + '/');
  const qr = await QR.toDataURL(urls[0], { margin: 1, width: 360, color: { dark: '#0d0f1a', light: '#ffffff' } });
  return { ok: true, urls, qr, network: ips[0].name };
});
ipcMain.handle('lan:stop', () => new Promise((res) => { if (!lanServer) return res(true); lanServer.close(() => { lanServer = null; lanPort = 0; res(true); }); }));

if (process.platform === 'win32') app.setAppUserModelId('com.vakaris.novastudio');
// Windows: keep painting even when Windows thinks the window is covered (glass windows could freeze until the mouse moved)
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
// Only one Nova Studio at a time: opening it again brings the open window to the front.
if (!process.env.NOVA_MULTI && !app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }
app.on('second-instance', () => {
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
});
app.whenReady().then(() => {
  // Mac needs an app menu for Cmd+C / Cmd+V / Cmd+Q to work in text fields. Windows and Linux keep the default.
  if (process.platform === 'darwin') {
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      { role: 'appMenu' }, { role: 'editMenu' },
      { label: 'View', submenu: [{ role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
      { role: 'windowMenu' },
    ]));
  }
  server.listen(0, '127.0.0.1', () => { previewPort = server.address().port; createWindow(); });
});
app.on('window-all-closed', () => { killAll(); app.quit(); });
app.on('activate', () => { if (win && !win.isDestroyed()) { win.show(); win.focus(); } }); // Mac: clicking the Dock icon brings the window back

// ---- Run a web project in its own window
let runWin = null;
ipcMain.handle('web:run', (e, file, title) => {
  const url = 'http://127.0.0.1:' + previewPort + '/' + file.split(/[\\/]/).map(encodeURIComponent).join('/');
  if (runWin && !runWin.isDestroyed()) { runWin.loadURL(url); runWin.focus(); return; }
  runWin = new BrowserWindow({ width: 1000, height: 720, title: title || 'My app', autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true } });
  runWin.loadURL(url);
});

// ---- Build a real Windows .exe (or Linux app) from a web project, using Nova Studio's own runtime
function copyDir(src, dst, skip) {
  fs.mkdirSync(dst, { recursive: true });
  for (const d of fs.readdirSync(src, { withFileTypes: true })) {
    if (skip && skip(d.name, src)) continue;
    const s = path.join(src, d.name), t = path.join(dst, d.name);
    if (d.isDirectory()) copyDir(s, t, skip); else fs.copyFileSync(s, t);
  }
}
function safeIcon(projectDir, rel) {
  if (!rel || !/\.png$/i.test(rel) || rel.includes('..')) return null;
  const p = path.resolve(projectDir, rel);
  return p.startsWith(path.resolve(projectDir) + path.sep) && fs.existsSync(p) ? p : null;
}
// PNG -> .ico (one 256x256 PNG entry, works on Windows Vista and newer)
function pngToIco(pngPath, outPath) {
  const img = nativeImage.createFromPath(pngPath);
  if (img.isEmpty()) throw new Error('The icon picture could not be read.');
  const png = img.resize({ width: 256, height: 256, quality: 'best' }).toPNG();
  const head = Buffer.alloc(22);
  head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(1, 4);
  head.writeUInt8(0, 6); head.writeUInt8(0, 7); head.writeUInt8(0, 8); head.writeUInt8(0, 9);
  head.writeUInt16LE(1, 10); head.writeUInt16LE(32, 12); head.writeUInt32LE(png.length, 14); head.writeUInt32LE(22, 18);
  fs.writeFileSync(outPath, Buffer.concat([head, png]));
}
function runFile(cmd, args) {
  return new Promise((res, rej) => require('child_process').execFile(cmd, args, { windowsHide: true, timeout: 60000 }, (err, so, se) => (err ? rej(new Error(String(se || err.message))) : res())));
}
ipcMain.handle('web:exportApp', async (e, projectDir, appName, appCfg = {}) => {
  try {
    const safe = (appName || 'MyApp').replace(/[^A-Za-z0-9 _-]/g, '').trim() || 'MyApp';
    const runtimeDir = path.dirname(process.execPath);
    const outDir = path.join(projectDir, 'build', process.platform === 'win32' ? 'windows' : process.platform, safe);
    fs.rmSync(outDir, { recursive: true, force: true });
    // 1) runtime, without Nova Studio's own app
    process.noAsar = true;
    copyDir(runtimeDir, outDir, (name, dir) => {
      const d = path.resolve(dir);
      if (d === path.resolve(runtimeDir)) return /^(uninstall.*\.exe|icon\.ico)$/i.test(name); // Nova's uninstaller and icon stay behind
      if (d === path.join(runtimeDir, 'resources')) return /^(app\.asar|app\.asar\.unpacked|app|default_app\.asar|rcedit-x64\.exe)$/.test(name);
      return false;
    });
    process.noAsar = false;
    // 2) rename the program
    const ext = process.platform === 'win32' ? '.exe' : '';
    const exeOld = path.join(outDir, path.basename(process.execPath));
    const exeNew = path.join(outDir, safe + ext);
    if (exeOld !== exeNew) fs.renameSync(exeOld, exeNew);
    // 3) the user's app
    const appDir = path.join(outDir, 'resources', 'app');
    copyDir(projectDir, path.join(appDir, 'web'), (name) => ['build', 'node_modules', '.git'].includes(name));
    fs.writeFileSync(path.join(appDir, 'package.json'), JSON.stringify({ name: safe.toLowerCase().replace(/\s+/g, '-'), productName: safe, main: 'main.js', version: /^\d+(\.\d+){0,3}$/.test(appCfg.version || '') ? appCfg.version : '1.0.0' }, null, 2));
    fs.writeFileSync(path.join(appDir, 'main.js'), appMain(safe, appCfg.icon));
    // 4) icon and file details on the .exe
    const icon = safeIcon(projectDir, appCfg.icon);
    const rcedit = path.join(process.resourcesPath, 'rcedit-x64.exe');
    if (process.platform === 'win32' && fs.existsSync(rcedit)) {
      const args = [exeNew, '--set-version-string', 'FileDescription', safe, '--set-version-string', 'ProductName', safe, '--set-version-string', 'OriginalFilename', safe + '.exe'];
      const ver = /^\d+(\.\d+){0,3}$/.test(appCfg.version || '') ? appCfg.version : null;
      if (ver) args.push('--set-file-version', ver, '--set-product-version', ver);
      if (icon) { const ico = path.join(outDir, 'resources', 'app.ico'); pngToIco(icon, ico); args.push('--set-icon', ico); }
      try { await runFile(rcedit, args); } catch (err) { return { ok: true, dir: outDir, exe: exeNew, warning: 'App made, but the icon could not be set: ' + err.message }; }
    }
    return { ok: true, dir: outDir, exe: exeNew };
  } catch (err) { process.noAsar = false; return { error: err.message }; }
});

// ---- Copy a web project into build/web (ready to upload)
ipcMain.handle('web:exportWeb', (e, projectDir) => {
  const out = path.join(projectDir, 'build', 'web');
  fs.rmSync(out, { recursive: true, force: true });
  copyDir(projectDir, out, (name) => ['build', 'node_modules', '.git'].includes(name));
  return { ok: true, dir: out };
});

// ---- Linux / macOS apps from a web project, on any computer
async function download(url, file, label) {
  const send = (m) => win && !win.isDestroyed() && win.webContents.send('task:progress', m);
  const resp = await net.fetch(url);
  if (!resp.ok) throw new Error('Download failed: HTTP ' + resp.status);
  const total = Number(resp.headers.get('content-length')) || 0;
  const tmp = file + '.part';
  const out = fs.createWriteStream(tmp);
  const reader = resp.body.getReader();
  let got = 0, last = -1;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    got += value.length;
    if (!out.write(Buffer.from(value))) await new Promise((r) => out.once('drain', r));
    const pct = total ? Math.floor((got / total) * 100) : 0;
    if (pct !== last && pct % 10 === 0) { last = pct; send('  ' + label + ' ' + pct + '%  (' + Math.round(got / 1048576) + ' MB)\n'); }
  }
  await new Promise((r) => out.end(r));
  fs.renameSync(tmp, file);
}
ipcMain.handle('web:exportArchive', async (e, projectDir, appName, platform, appCfg = {}) => {
  const send = (m) => win && !win.isDestroyed() && win.webContents.send('task:progress', m);
  try {
    const name = (appName || 'MyApp').replace(/[^A-Za-z0-9 _-]/g, '').trim() || 'MyApp';
    const v = process.versions.electron;
    const arch = platform === 'darwin' ? (process.env.NOVA_MAC_ARCH || 'x64') : 'x64';
    const zipName = `electron-v${v}-${platform}-${arch}.zip`;
    const cache = path.join(app.getPath('userData'), 'runtimes');
    fs.mkdirSync(cache, { recursive: true });
    const runtimeZip = path.join(cache, zipName);
    if (!fs.existsSync(runtimeZip)) {
      send('Downloading the ' + (platform === 'darwin' ? 'macOS' : 'Linux') + ' app engine (only the first time, ~100 MB)…\n');
      await download(`https://github.com/electron/electron/releases/download/v${v}/${zipName}`, runtimeZip, 'engine');
    }
    const outDir = path.join(projectDir, 'build', platform === 'darwin' ? 'macos' : 'linux');
    fs.mkdirSync(outDir, { recursive: true });
    const outFile = path.join(outDir, name + (platform === 'darwin' ? '-macOS.tar.gz' : '-linux-x64.tar.gz'));
    await buildArchive({ runtimeZip, platform, projectDir, name, outFile, log: send, icon: appCfg.icon, id: appCfg.id, version: appCfg.version });
    return { ok: true, dir: outDir, file: outFile };
  } catch (err) { return { error: err.message }; }
});

// ---- Flutter: one-click install into Nova Studio's own folder
function flutterHome() { return path.join(app.getPath('userData'), 'sdk', 'flutter'); }
function flutterBin() { return path.join(flutterHome(), 'bin'); }
function procEnv() {
  const env = { ...process.env };
  const key = Object.keys(env).find((k) => k.toUpperCase() === 'PATH') || 'PATH';
  if (fs.existsSync(flutterBin())) env[key] = flutterBin() + path.delimiter + (env[key] || '');
  return android.patchEnv(env);
}
ipcMain.handle('flutter:install', async (e) => {
  const send = (msg) => win && !win.isDestroyed() && win.webContents.send('flutter:progress', msg);
  try {
    const os_ = { win32: 'windows', darwin: 'macos', linux: 'linux' }[process.platform];
    send('Looking for the newest Flutter…\n');
    const rel = await (await net.fetch(`https://storage.googleapis.com/flutter_infra_release/releases/releases_${os_}.json`)).json();
    const hash = rel.current_release.stable;
    const r = rel.releases.find((x) => x.hash === hash && x.channel === 'stable' && (!x.dart_sdk_arch || x.dart_sdk_arch === (process.arch === 'arm64' ? 'arm64' : 'x64')))
      || rel.releases.find((x) => x.hash === hash);
    const url = rel.base_url + '/' + r.archive;
    send('Downloading Flutter ' + r.version + ' (about 1 GB, this takes a while)…\n');
    const sdkDir = path.dirname(flutterHome());
    fs.mkdirSync(sdkDir, { recursive: true });
    const archive = path.join(sdkDir, path.basename(r.archive));
    const resp = await net.fetch(url);
    if (!resp.ok) throw new Error('Download failed: HTTP ' + resp.status);
    const total = Number(resp.headers.get('content-length')) || 0;
    const out = fs.createWriteStream(archive);
    const reader = resp.body.getReader();
    let got = 0, lastPct = -1;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      got += value.length;
      if (!out.write(Buffer.from(value))) await new Promise((res) => out.once('drain', res));
      const pct = total ? Math.floor((got / total) * 100) : 0;
      if (pct !== lastPct && pct % 5 === 0) { lastPct = pct; send('  ' + pct + '%  (' + Math.round(got / 1048576) + ' MB)\n'); }
    }
    await new Promise((res) => out.end(res));
    send('Unpacking…\n');
    fs.rmSync(flutterHome(), { recursive: true, force: true });
    await new Promise((res, rej) => {
      const p = spawn('tar', ['-xf', archive, '-C', sdkDir], { windowsHide: true });
      p.on('error', rej); p.on('close', (c) => (c === 0 ? res() : rej(new Error('Unpacking failed (code ' + c + ')'))));
    });
    fs.rmSync(archive, { force: true });
    send('Flutter installed in ' + flutterHome() + '\n');
    return { ok: true };
  } catch (err) { send('Error: ' + err.message + '\n'); return { error: err.message }; }
});

// ---- window controls
ipcMain.on('win:min', () => win.minimize());
ipcMain.on('win:max', () => (win.isMaximized() ? win.unmaximize() : win.maximize()));
ipcMain.on('win:close', () => win.close());

// ---- settings
ipcMain.handle('settings:get', () => ({ ...loadSettings(), glassSupported: glassSupported(), platform: process.platform, version: app.getVersion() }));
function glassOn() { const s = loadSettings(); return s.theme === 'Glass' && s.glassMaterial !== 'nova' && glassSupported(); }
function applyMaterial() {
  if (!win || win.isDestroyed() || typeof win.setBackgroundMaterial !== 'function') return;
  const s = loadSettings();
  const g = glassOn();
  win.setBackgroundColor(g ? '#00000000' : (s.theme === 'Light' ? '#dfe3ee' : '#0e1020'));
  win.setBackgroundMaterial(g ? s.glassMaterial : 'none');
}
ipcMain.handle('settings:set', (e, s) => {
  const before = loadSettings();
  const clean = { ...before, ...s };
  delete clean.glassSupported; delete clean.platform; delete clean.version;
  saveSettings(clean);
  if (before.theme !== clean.theme || before.glassMaterial !== clean.glassMaterial) applyMaterial();
  if (before.zoom !== clean.zoom && win) win.webContents.setZoomFactor(clean.zoom || 1);
  return clean;
});

// ---- files
const IGNORE = new Set(['node_modules', '.git', '.dart_tool', 'build', '.idea', '.gradle', '.DS_Store']);
ipcMain.handle('fs:openFolder', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'] });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle('fs:pickParent', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Where to create the project', properties: ['openDirectory', 'createDirectory'] });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle('fs:list', (e, dir) => {
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter((d) => !IGNORE.has(d.name))
      .map((d) => ({ name: d.name, path: path.join(dir, d.name), dir: d.isDirectory() }))
      .sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name) : a.dir ? -1 : 1));
  } catch { return []; }
});
ipcMain.handle('fs:read', (e, p) => {
  const st = fs.statSync(p);
  if (st.size > 5 * 1024 * 1024) return { tooBig: true };
  const buf = fs.readFileSync(p);
  if (buf.includes(0)) return { binary: true };
  return { text: buf.toString('utf8') };
});
ipcMain.handle('fs:write', (e, p, text) => { fs.writeFileSync(p, text, 'utf8'); return true; });
ipcMain.handle('fs:exists', (e, p) => fs.existsSync(p));
ipcMain.handle('fs:newFile', (e, p) => { if (!fs.existsSync(p)) fs.writeFileSync(p, ''); return true; });
ipcMain.handle('fs:newFolder', (e, p) => { fs.mkdirSync(p, { recursive: true }); return true; });
ipcMain.handle('fs:rename', (e, from, to) => {
  if (fs.existsSync(to)) return { error: 'Something with that name already exists.' };
  fs.renameSync(from, to); return { ok: true };
});
ipcMain.handle('fs:trash', async (e, p) => { await shell.trashItem(p); return true; });
// pick any picture and copy it into the project's images folder
ipcMain.handle('fs:pickImage', async (e, projectDir) => {
  const r = await dialog.showOpenDialog(win, { title: 'Choose a picture', properties: ['openFile'], filters: [{ name: 'Pictures', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  const src = r.filePaths[0];
  const root = path.resolve(projectDir);
  if (path.resolve(src).startsWith(root + path.sep)) return path.relative(root, src).split(path.sep).join('/');
  const dir = path.join(root, 'images');
  fs.mkdirSync(dir, { recursive: true });
  let base = path.basename(src).replace(/[^\w.-]+/g, '-'), dest = path.join(dir, base), k = 1;
  while (fs.existsSync(dest)) dest = path.join(dir, base.replace(/(\.\w+)$/, '-' + k++ + '$1'));
  fs.copyFileSync(src, dest);
  return 'images/' + path.basename(dest);
});
// pick a PNG picture and copy it into the project
ipcMain.handle('fs:pickIcon', async (e, projectDir) => {
  const r = await dialog.showOpenDialog(win, { title: 'Choose an app icon (square PNG, 512×512 or bigger is best)', properties: ['openFile'], filters: [{ name: 'PNG pictures', extensions: ['png'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  const src = r.filePaths[0];
  const root = path.resolve(projectDir);
  if (path.resolve(src).startsWith(root + path.sep)) return path.relative(root, src).split(path.sep).join('/');
  fs.copyFileSync(src, path.join(root, 'icon.png'));
  return 'icon.png';
});
ipcMain.on('fs:reveal', (e, p) => shell.showItemInFolder(p));
ipcMain.on('clip:write', (e, t) => clipboard.writeText(String(t)));
// search text in all project files
ipcMain.handle('fs:search', (e, root, query, opts = {}) => {
  const results = [];
  if (!query) return results;
  let re;
  try {
    const src = opts.regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    re = new RegExp(src, opts.caseSensitive ? 'g' : 'gi');
  } catch { return { error: 'Bad search pattern' }; }
  let total = 0;
  (function walk(dir) {
    if (total >= 1000) return;
    let items; try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const d of items) {
      if (IGNORE.has(d.name)) continue;
      const p = path.join(dir, d.name);
      if (d.isDirectory()) { walk(p); continue; }
      let buf; try { const st = fs.statSync(p); if (st.size > 1024 * 1024) continue; buf = fs.readFileSync(p); } catch { continue; }
      if (buf.includes(0)) continue;
      const lines = buf.toString('utf8').split(/\r?\n/);
      const matches = [];
      lines.forEach((text, i) => {
        re.lastIndex = 0;
        const m = re.exec(text);
        if (m && total < 1000) { total++; matches.push({ line: i + 1, col: m.index + 1, len: m[0].length || 1, text: text.slice(0, 300) }); }
      });
      if (matches.length) results.push({ path: p, matches });
    }
  })(root);
  return results;
});
ipcMain.on('win:zoom', (e, z) => win.webContents.setZoomFactor(z));
// Is there a newer Nova Studio on GitHub? (only reads the public release list)
const RELEASES = 'https://github.com/Vakajank-cy/nova-studio/releases/latest';
function newerThan(a, b) {
  const pa = String(a).replace(/^v/, '').split('.').map(Number), pb = String(b).replace(/^v/, '').split('.').map(Number);
  for (let i = 0; i < 3; i++) { if ((pa[i] || 0) > (pb[i] || 0)) return true; if ((pa[i] || 0) < (pb[i] || 0)) return false; }
  return false;
}
ipcMain.handle('app:checkUpdate', async () => {
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 15000);
    const r = await net.fetch('https://api.github.com/repos/Vakajank-cy/nova-studio/releases/latest', { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Nova-Studio' }, signal: ctl.signal });
    clearTimeout(t);
    if (!r.ok) return { error: 'HTTP ' + r.status };
    const j = await r.json();
    const latest = String(j.tag_name || '').replace(/^v/, '');
    return { current: app.getVersion(), latest, newer: newerThan(latest, app.getVersion()), url: j.html_url || RELEASES };
  } catch (err) { return { error: err.message }; }
});
ipcMain.on('app:restart', () => { app.relaunch(); app.exit(0); });

// ---- Git (runs the real git program; arguments are passed as a list, never through a shell)
const { execFile } = require('child_process');
ipcMain.handle('git:run', (e, args, cwd) => new Promise((res) => {
  if (!Array.isArray(args) || !args.every((a) => typeof a === 'string')) return res({ code: 1, stdout: '', stderr: 'bad arguments' });
  execFile('git', args, { cwd, env: procEnv(), windowsHide: true, maxBuffer: 32 * 1024 * 1024, timeout: 120000 }, (err, stdout, stderr) => {
    res({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout: String(stdout), stderr: String(stderr || (err && err.message) || '') });
  });
}));

// ---- Cloud builds on GitHub Actions
const cloud = require('./cloud');
cloud.init({ app, net, send: (m) => win && !win.isDestroyed() && win.webContents.send('task:progress', m) });
ipcMain.handle('gh:status', () => cloud.status());
ipcMain.handle('gh:setToken', (e, t) => cloud.setToken(t));
ipcMain.handle('gh:logout', () => cloud.logout());
ipcMain.handle('gh:build', (e, opts) => cloud.build(opts));
ipcMain.handle('gh:cancel', () => cloud.cancel());
ipcMain.handle('gh:publish', (e, opts) => cloud.publish(opts));
ipcMain.handle('fs:pickFiles', async (e, startDir) => {
  const r = await dialog.showOpenDialog(win, { title: 'Choose files for the release', defaultPath: startDir, properties: ['openFile', 'multiSelections'] });
  return r.canceled ? [] : r.filePaths;
});

// all files of a project (for Quick Open)
ipcMain.handle('fs:allFiles', (e, root) => {
  const out = [];
  (function walk(dir, rel) {
    if (out.length >= 5000) return;
    let items; try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const d of items) {
      if (IGNORE.has(d.name)) continue;
      const r = rel ? rel + '/' + d.name : d.name;
      if (d.isDirectory()) walk(path.join(dir, d.name), r); else out.push(r);
    }
  })(root, '');
  return out;
});

// ---- project templates (non-Flutter ones are written directly)
ipcMain.handle('project:create', (e, kind, parent, name) => {
  const dir = path.join(parent, name);
  if (fs.existsSync(dir)) return { error: 'A folder with this name already exists.' };
  fs.mkdirSync(dir, { recursive: true });
  for (const [f, t] of Object.entries(TEMPLATES[kind] || TEMPLATES.empty)) fs.writeFileSync(path.join(dir, f), t);
  return { dir };
});

// ---- processes (terminal / build)
const procs = new Map();
let nextId = 1;
ipcMain.handle('proc:run', (e, cmd, cwd) => {
  const id = nextId++;
  const p = spawn(cmd, { cwd: cwd || os.homedir(), shell: true, env: procEnv(), windowsHide: true, detached: process.platform !== 'win32' }); // own process group on Mac/Linux so Stop ends everything it started
  procs.set(id, p);
  const send = (kind, data) => win && !win.isDestroyed() && win.webContents.send('proc:data', { id, kind, data: String(data) });
  p.stdout.on('data', (d) => send('out', d));
  p.stderr.on('data', (d) => send('err', d));
  p.on('error', (err) => send('err', err.message + '\n'));
  // 'close' waits for every program that shares the output, so "start app.exe" would look busy until the app closes.
  // Finish on 'exit' too, after a short pause for the last output.
  let ended = false;
  const end = (code) => { if (ended) return; ended = true; procs.delete(id); send('exit', code == null ? 1 : code); };
  p.on('close', end);
  p.on('exit', (code) => setTimeout(() => end(code), 400));
  return id;
});
ipcMain.handle('proc:input', (e, id, text) => { const p = procs.get(id); if (p) p.stdin.write(text); });
function killAll() { for (const p of procs.values()) { try { treeKill(p); } catch {} } }
function treeKill(p) {
  if (process.platform === 'win32') spawn('taskkill', ['/pid', String(p.pid), '/T', '/F'], { windowsHide: true });
  else { try { process.kill(-p.pid, 'SIGTERM'); } catch { try { p.kill('SIGTERM'); } catch {} } }
}
ipcMain.handle('proc:kill', (e, id) => { const p = procs.get(id); if (p) treeKill(p); });

// tool check, e.g. "flutter --version"
ipcMain.handle('tool:check', (e, cmd) => new Promise((res) => {
  const p = spawn(cmd, { shell: true, env: procEnv(), windowsHide: true });
  let out = '';
  p.stdout.on('data', (d) => (out += d));
  p.on('error', () => res(null));
  p.on('close', (c) => res(c === 0 ? out.split('\n')[0].trim() : null));
  setTimeout(() => { try { p.kill(); } catch {} res(null); }, 20000);
}));

ipcMain.on('open:external', (e, url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); });
ipcMain.on('open:path', (e, p) => shell.openPath(p));
