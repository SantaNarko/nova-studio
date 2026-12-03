// Nova Studio - cross-platform app packaging without extra tools.
// Reads an official Electron runtime .zip (for Linux or macOS) and writes a .tar.gz
// with the user's web app inside, keeping file permissions and symlinks.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// ---------- ZIP reader (central directory based)
function readZip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 70000); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Not a valid zip file');
  let count = buf.readUInt16LE(eocd + 10);
  let cdOff = buf.readUInt32LE(eocd + 16);
  // zip64 end of central directory
  if (cdOff === 0xffffffff || count === 0xffff) {
    const loc = eocd - 20;
    if (buf.readUInt32LE(loc) === 0x07064b50) {
      const z64 = Number(buf.readBigUInt64LE(loc + 8));
      count = Number(buf.readBigUInt64LE(z64 + 32));
      cdOff = Number(buf.readBigUInt64LE(z64 + 48));
    }
  }
  const entries = [];
  let p = cdOff;
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('Broken zip directory');
    const madeBy = buf.readUInt16LE(p + 4) >> 8;
    const method = buf.readUInt16LE(p + 10);
    let compSize = buf.readUInt32LE(p + 20);
    let size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28), extraLen = buf.readUInt16LE(p + 30), commentLen = buf.readUInt16LE(p + 32);
    const ext = buf.readUInt32LE(p + 38);
    let local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    // zip64 extra field
    let e = p + 46 + nameLen; const eEnd = e + extraLen;
    while (e + 4 <= eEnd) {
      const id = buf.readUInt16LE(e), len = buf.readUInt16LE(e + 2);
      if (id === 0x0001) {
        let q = e + 4;
        if (size === 0xffffffff) { size = Number(buf.readBigUInt64LE(q)); q += 8; }
        if (compSize === 0xffffffff) { compSize = Number(buf.readBigUInt64LE(q)); q += 8; }
        if (local === 0xffffffff) { local = Number(buf.readBigUInt64LE(q)); q += 8; }
      }
      e += 4 + len;
    }
    const unixMode = madeBy === 3 ? (ext >>> 16) : 0;
    entries.push({ name, method, compSize, size, local, mode: unixMode, dir: name.endsWith('/') });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return {
    entries,
    data(entry) {
      const l = entry.local;
      const start = l + 30 + buf.readUInt16LE(l + 26) + buf.readUInt16LE(l + 28);
      const raw = buf.subarray(start, start + entry.compSize);
      return entry.method === 0 ? raw : zlib.inflateRawSync(raw);
    }
  };
}

// ---------- TAR writer (ustar + pax for long names)
function header(name, { size = 0, mode = 0o644, type = '0', link = '' }) {
  const h = Buffer.alloc(512);
  const str = (s, off, len) => h.write(s, off, Math.min(Buffer.byteLength(s), len), 'utf8');
  const oct = (n, off, len) => str(n.toString(8).padStart(len - 1, '0') + '\0', off, len);
  str(name, 0, 100);
  oct(mode & 0o7777, 100, 8); oct(0, 108, 8); oct(0, 116, 8);
  oct(size, 124, 12); oct(Math.floor(Date.now() / 1000), 136, 12);
  h.fill(' ', 148, 156);
  str(type, 156, 1); str(link, 157, 100);
  str('ustar\0', 257, 6); str('00', 263, 2);
  str('nova', 265, 32); str('nova', 297, 32);
  let sum = 0; for (let i = 0; i < 512; i++) sum += h[i];
  str(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8);
  return h;
}
function pad(size) { const r = size % 512; return r ? Buffer.alloc(512 - r) : Buffer.alloc(0); }

class TarGz {
  constructor(file) {
    this.gz = zlib.createGzip({ level: 6 });
    this.out = fs.createWriteStream(file);
    this.gz.pipe(this.out);
  }
  async write(b) { if (!this.gz.write(b)) await new Promise((r) => this.gz.once('drain', r)); }
  async add(name, { data = Buffer.alloc(0), mode = 0o644, type = '0', link = '' } = {}) {
    const long = Buffer.byteLength(name) > 99 || Buffer.byteLength(link) > 99;
    if (long) {
      let rec = '';
      for (const [k, v] of [['path', name], ...(link ? [['linkpath', link]] : [])]) {
        const body = ` ${k}=${v}\n`;
        const base = Buffer.byteLength(body);
        let len = base + String(base).length;
        if (String(len).length !== String(base).length) len = base + String(len).length;
        rec += len + body;
      }
      const pb = Buffer.from(rec, 'utf8');
      await this.write(header('PaxHeader', { size: pb.length, type: 'x' }));
      await this.write(pb); await this.write(pad(pb.length));
    }
    const size = type === '0' ? data.length : 0;
    await this.write(header(long ? name.slice(0, 99) : name, { size, mode, type, link: long ? link.slice(0, 99) : link }));
    if (size) { await this.write(data); await this.write(pad(size)); }
  }
  async end() {
    await this.write(Buffer.alloc(1024));
    await new Promise((r) => { this.out.on('close', r); this.gz.end(); });
  }
}

// ---------- user app files
function listFiles(dir, base = '', skip = new Set(['build', 'node_modules', '.git'])) {
  const out = [];
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    if (skip.has(d.name)) continue;
    const rel = base ? base + '/' + d.name : d.name;
    if (d.isDirectory()) out.push(...listFiles(path.join(dir, d.name), rel, skip));
    else if (d.isFile()) out.push(rel);
  }
  return out;
}
function appMain(name, icon) {
  return `const { app, BrowserWindow } = require('electron');
const path = require('path');
app.whenReady().then(() => {
  const w = new BrowserWindow({ width: 1000, height: 720, title: ${JSON.stringify(name)}, autoHideMenuBar: true,${icon && /^[\w ./-]+\.png$/i.test(icon) && !icon.includes('..') ? `
    icon: path.join(__dirname, 'web', ${JSON.stringify(icon)}),` : ''}
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true } });
  w.on('page-title-updated', (e) => e.preventDefault()); // keep the app name in the title bar
  w.loadFile(path.join(__dirname, 'web', 'index.html'));
});
app.on('window-all-closed', () => app.quit());
`;
}

// Put the app's own name, ID and version into the Mac Info.plist.
function macPlist(xml, { name, id, version }) {
  const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const set = (key, val) => {
    const re = new RegExp('(<key>' + key + '</key>\\s*<string>)[^<]*(</string>)');
    if (re.test(xml)) xml = xml.replace(re, (m, a, b) => a + esc(val) + b);
    else xml = xml.replace(/<dict>/, '<dict>\n\t<key>' + key + '</key>\n\t<string>' + esc(val) + '</string>');
  };
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '') || 'app';
  set('CFBundleName', name.slice(0, 15));
  set('CFBundleDisplayName', name);
  set('CFBundleIdentifier', /^[A-Za-z0-9.-]+$/.test(id || '') ? id : 'com.novastudio.' + slug);
  set('CFBundleShortVersionString', version);
  set('CFBundleVersion', version);
  return xml;
}
// A Mac .icns that holds the PNG as-is (macOS reads PNG data inside icns).
function pngToIcns(png) {
  const w = png.length > 24 ? png.readUInt32BE(16) : 512;
  const type = w >= 1024 ? 'ic10' : w >= 512 ? 'ic09' : w >= 256 ? 'ic08' : 'ic07';
  const head = Buffer.alloc(8); head.write(type, 0, 'ascii'); head.writeUInt32BE(png.length + 8, 4);
  const top = Buffer.alloc(8); top.write('icns', 0, 'ascii'); top.writeUInt32BE(png.length + 16, 4);
  return Buffer.concat([top, head, png]);
}

/**
 * Make <name>-linux-x64.tar.gz or <name>-macos.tar.gz from a runtime zip and a web project.
 * platform: 'linux' | 'darwin'
 */
async function buildArchive({ runtimeZip, platform, projectDir, name, outFile, log = () => {}, icon, id, version }) {
  version = /^\d+(\.\d+){0,3}$/.test(version || '') ? version : '1.0.0';
  const zip = readZip(fs.readFileSync(runtimeZip));
  const tar = new TarGz(outFile);
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'app';
  const root = platform === 'darwin' ? '' : name + '/';
  let resDir;
  const map = (n) => {
    if (platform === 'darwin') {
      if (!n.startsWith('Electron.app/')) return null; // skip LICENSE etc. outside the .app
      return n.replace(/^Electron\.app\//, name + '.app/');
    }
    if (n === 'electron') return root + slug;
    return root + n;
  };
  if (platform === 'darwin') resDir = name + '.app/Contents/Resources/';
  else resDir = root + 'resources/';

  let iconPng = null;
  if (icon && /^[\w ./-]+\.png$/i.test(icon) && !icon.includes('..')) { try { iconPng = fs.readFileSync(path.join(projectDir, ...icon.split('/'))); } catch {} }
  log('Packing the app (this can take a minute)…\n');
  for (const e of zip.entries) {
    if (/(^|\/)default_app\.asar$/.test(e.name)) continue;
    const target = map(e.name);
    if (!target) continue;
    const isLink = (e.mode & 0o170000) === 0o120000;
    if (e.dir) { await tar.add(target, { type: '5', mode: e.mode & 0o7777 || 0o755 }); continue; }
    let data = zip.data(e);
    if (platform === 'darwin' && target === name + '.app/Contents/Info.plist') data = Buffer.from(macPlist(data.toString('utf8'), { name, id, version }));
    if (platform === 'darwin' && target === name + '.app/Contents/Resources/electron.icns' && iconPng) data = pngToIcns(iconPng);
    if (isLink) await tar.add(target, { type: '2', link: data.toString('utf8'), mode: 0o777 });
    else await tar.add(target, { data, mode: (e.mode & 0o7777) || 0o644 });
  }
  log('Adding your app…\n');
  await tar.add(resDir + 'app/package.json', { data: Buffer.from(JSON.stringify({ name: slug, productName: name, version, main: 'main.js' }, null, 2)) });
  await tar.add(resDir + 'app/main.js', { data: Buffer.from(appMain(name, icon)) });
  for (const rel of listFiles(projectDir)) {
    await tar.add(resDir + 'app/web/' + rel, { data: fs.readFileSync(path.join(projectDir, ...rel.split('/'))) });
  }
  if (platform === 'linux') {
    await tar.add(root + 'run.sh', { mode: 0o755, data: Buffer.from(`#!/bin/sh\ncd "$(dirname "$0")"\nexec ./${slug} --no-sandbox "$@"\n`) });
    await tar.add(root + 'README.txt', { data: Buffer.from(`${name} for Linux\n\nUnpack, then run:  ./run.sh\n\nMade with Nova Studio.\n`) });
  }
  if (platform === 'darwin') {
    await tar.add(name + ' - READ ME.txt', { data: Buffer.from(
`${name} for Mac\n\nUnpack and move ${name}.app to Applications.\n\n` +
`This app is not signed by Apple. If the Mac says it is "damaged" or "can't be opened", open Terminal and run:\n\n` +
`  xattr -cr "/Applications/${name}.app"\n  codesign --force --deep -s - "/Applications/${name}.app"\n\n` +
`Then right-click the app and choose Open. Needs macOS 10.15 or newer.\n\nMade with Nova Studio.\n`) });
  }
  await tar.end();
  return outFile;
}

module.exports = { readZip, buildArchive, listFiles, macPlist, pngToIcns, appMain };
