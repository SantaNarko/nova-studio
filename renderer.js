// ================= Nova Studio 0.3 - renderer =================
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const api = window.nova;
const ic = (n) => (window.ICONS[n] || '');

const TARGETS = [
  { id: 'ipa', label: 'iPhone', out: '.ipa' },
  { id: 'apk', label: 'Android', out: '.apk' },
  { id: 'exe', label: 'Windows', out: '.exe' },
  { id: 'linux', label: 'Linux', out: 'Linux app' },
  { id: 'mac', label: 'macOS', out: 'Mac app' },
  { id: 'web', label: 'Web', out: 'website' }
];
const DEVICES = {
  iphone: { label: 'iPhone', icon: 'phone', w: 390, h: 844, pad: 9, top: 0, sb: 47 },
  android: { label: 'Android', icon: 'phone', w: 412, h: 915, pad: 9, top: 0, sb: 32 },
  tablet: { label: 'Tablet', icon: 'tablet', w: 820, h: 1180, pad: 12, top: 0 },
  desktop: { label: 'Desktop', icon: 'monitor', w: 1280, h: 800, pad: 0, top: 28 }
};
const ACCENTS = ['#8EA8FF', '#5EE6C8', '#FF9F6B', '#C79BFF', '#FF7AA8', '#FFD75E', '#6CB4FF'];
const LANGS = { js: 'javascript', mjs: 'javascript', cjs: 'javascript', ts: 'typescript', json: 'json', html: 'html', htm: 'html', css: 'css',
  scss: 'scss', md: 'markdown', dart: 'dart', py: 'python', java: 'java', kt: 'kotlin', swift: 'swift', c: 'c', h: 'c', cpp: 'cpp',
  cs: 'csharp', go: 'go', rs: 'rust', yaml: 'yaml', yml: 'yaml', xml: 'xml', sh: 'shell', ps1: 'powershell', bat: 'bat', sql: 'sql',
  gradle: 'java', php: 'php', rb: 'ruby', lua: 'lua', svg: 'xml', txt: 'plaintext' };
const TEMPLATES = [
  { id: 'web', name: 'Web app', desc: 'HTML, CSS and JavaScript. Becomes a Windows, Linux or Mac app.', icon: 'globe', color: '#6cb4ff' },
  { id: 'landing', name: 'Landing page', desc: 'A good-looking website to show something off.', icon: 'layout', color: '#c79bff' },
  { id: 'game', name: 'Mini game', desc: 'A canvas game you can play right away.', icon: 'gamepad', color: '#ffb86b' },
  { id: 'visual', name: 'Visual app', desc: 'Build by dragging blocks onto the phone. No code needed.', icon: 'design', color: '#5ee6c8' },
  { id: 'androidos', name: 'Android OS', desc: 'Your own Android system: name, wallpaper, boot animation and apps.', icon: 'android', color: '#3ddc84' },
  { id: 'flutter', name: 'Flutter app', desc: 'One code for iPhone, Android, Windows, Linux and Mac.', icon: 'flutter', color: '#4fc3f7' },
  { id: 'empty', name: 'Empty project', desc: 'Start from nothing.', icon: 'blank', color: '#a3a9be' }
];

let settings = {};
let editor = null;
let project = null;               // { dir, kind }
let target = 'exe';
const open = new Map();           // path -> { model, saved, view }
let active = null;
let curProc = null;
let flutterOk = null;
let installing = false;
const expanded = new Set();
let fileCache = null;

// ---------------- helpers
const sep = () => (project && project.dir.includes('\\') ? '\\' : '/');
function join(a, b) { const s = a.includes('\\') ? '\\' : '/'; return a.replace(/[\\/]+$/, '') + s + b; }
function baseName(p) { return p.split(/[\\/]/).pop(); }
function dirName(p) { return p.replace(/[\\/][^\\/]*$/, ''); }
function ext(p) { const b = baseName(p); return b.includes('.') ? b.split('.').pop().toLowerCase() : ''; }
function langFor(p) { return LANGS[ext(p)] || 'plaintext'; }
function relPath(p) { return project ? p.slice(project.dir.length).replace(/^[\\/]+/, '').replace(/\\/g, '/') : p; }
function fromRel(r) { return join(project.dir, r.split('/').join(sep())); }
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
function el(tag, cls, html) { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
function fileIcon(name, isDir, isOpen) {
  if (isDir) return `<span class="ico" style="color:var(--accent)">${ic(isOpen ? 'folderOpen' : 'folder')}</span>`;
  const c = window.FILE_COLORS[ext(name)] || 'var(--muted)';
  return `<span class="ico" style="color:${c}">${ic('files')}</span>`;
}
function hydrateIcons(root = document) {
  root.querySelectorAll('[data-icon]').forEach((e) => {
    if (e.dataset.iconDone) return;
    e.dataset.iconDone = '1';
    e.insertAdjacentHTML('afterbegin', ic(e.dataset.icon));
  });
}

// ---------------- toasts
function toast(msg, kind = 'info', action, ms = 4500) {
  const t = el('div', 'toast ' + kind);
  t.innerHTML = ic(kind === 'ok' ? 'check' : kind === 'err' ? 'alert' : 'info');
  const m = el('div', 't-msg'); m.textContent = msg; t.appendChild(m);
  if (action) { const b = el('button', 'btn'); b.textContent = action.label; b.onclick = () => { action.run(); close(); }; t.appendChild(b); }
  const x = el('button', 'icon sm', ic('x')); x.setAttribute('aria-label', 'Dismiss'); x.onclick = () => close(); t.appendChild(x);
  $('#toasts').appendChild(t);
  let done = false;
  function close() { if (done) return; done = true; t.classList.add('out'); setTimeout(() => t.remove(), 220); }
  setTimeout(close, action ? ms * 2 : ms);
}
// Errors inside the editor engine (Monaco, Emmet) are logged, not shown: they never affect the user's files.
const editorInternal = (stack) => /monaco-editor|emmet-monaco|vs\/editor/.test(stack || '');
let lastErr = '', lastErrAt = 0;
function reportError(msg, stack) {
  if (editorInternal(stack)) { console.warn('[editor]', msg, stack); return; }
  if (msg === lastErr && Date.now() - lastErrAt < 5000) return; // no floods of the same message
  lastErr = msg; lastErrAt = Date.now();
  toast('Something went wrong: ' + msg, 'err');
}
window.addEventListener('error', (e) => { if (/ResizeObserver/.test(e.message || '')) return; reportError(e.message, (e.error && e.error.stack) || e.filename); });
window.addEventListener('unhandledrejection', (e) => {
  const r = e.reason, msg = (r && r.message) || String(r || '');
  // Monaco cancels its own background work when a file closes: that is normal, not an error
  if ((r && r.name === 'Canceled') || msg === 'Canceled' || /^Canceled/.test(msg)) { e.preventDefault(); return; }
  reportError(msg, r && r.stack);
});

// ---------------- settings & theme
function applySettings() {
  const b = document.body;
  b.classList.remove('theme-glass', 'theme-dark', 'theme-light');
  b.classList.add('theme-' + settings.theme.toLowerCase());
  b.classList.toggle('no-acrylic', !settings.glassSupported || settings.glassMaterial === 'nova');
  b.classList.toggle('glass-hq', settings.glassFx !== false);
  b.classList.toggle('hide-preview', !settings.showPreview);
  b.classList.toggle('hide-terminal', !settings.showTerminal);
  const root = document.documentElement.style;
  root.setProperty('--accent', settings.accent);
  root.setProperty('--glass', settings.glass);
  if (settings.sideW) root.setProperty('--side-w', settings.sideW + 'px');
  if (settings.prevW) root.setProperty('--prev-w', settings.prevW + 'px');
  if (settings.termH) root.setProperty('--term-h', settings.termH + 'px');
  if (window.monaco) monaco.editor.setTheme(settings.theme === 'Light' ? 'nova-light' : 'nova-dark');
  for (const ed of [editor, editor2]) if (ed) ed.updateOptions({ fontSize: settings.fontSize, minimap: { enabled: settings.minimap }, wordWrap: settings.wordWrap ? 'on' : 'off' });
  renderWinButtons();
  $('#sbSave').textContent = 'Auto save: ' + (settings.autoSave ? 'On' : 'Off');
  layoutDevice();
}
const persist = debounce(() => api.settings.set(settings), 300);
function saveSettings(patch) { Object.assign(settings, patch); applySettings(); persist(); }

function renderWinButtons() {
  const L = $('#winbtnsLeft'), R = $('#winbtnsRight');
  L.innerHTML = ''; R.innerHTML = '';
  if (settings.windowButtons === 'left') {
    [['#ff5f57', api.win.close, 'Close'], ['#febc2e', api.win.min, 'Minimize'], ['#28c840', api.win.max, 'Maximize']].forEach(([c, fn, n]) => {
      const b = el('button'); b.style.background = c; b.setAttribute('aria-label', n); b.title = n; b.onclick = fn; L.appendChild(b);
    });
  } else {
    const min = '<svg viewBox="0 0 12 12"><path d="M1 6h10" stroke="currentColor" stroke-width="1.2"/></svg>';
    const max = '<svg viewBox="0 0 12 12" fill="none"><rect x="1.5" y="1.5" width="9" height="9" rx="1" stroke="currentColor" stroke-width="1.2"/></svg>';
    const cls = '<svg viewBox="0 0 12 12"><path d="M1.5 1.5l9 9M10.5 1.5l-9 9" stroke="currentColor" stroke-width="1.2"/></svg>';
    [[min, api.win.min, 'Minimize', ''], [max, api.win.max, 'Maximize', ''], [cls, api.win.close, 'Close', 'close']].forEach(([svg, fn, n, c]) => {
      const b = el('button', c, svg); b.title = n; b.setAttribute('aria-label', n); b.onclick = fn; R.appendChild(b);
    });
  }
}
$('#titlebar').addEventListener('dblclick', (e) => { if (e.target === $('#titlebar') || e.target.classList.contains('spacer')) api.win.max(); });

// ---------------- targets
function renderTargets() {
  const box = $('#targets'); box.innerHTML = '';
  TARGETS.forEach((t) => {
    const b = el('button', t.id === target ? 'on' : '');
    b.textContent = t.label;
    b.setAttribute('aria-pressed', t.id === target);
    b.onclick = () => { target = t.id; renderTargets(); };
    box.appendChild(b);
  });
  const t = TARGETS.find((x) => x.id === target);
  $('#buildLabel').textContent = project && project.kind === 'aosp' ? 'Build Android OS' : 'Build ' + t.out;
  $('#sbTarget').textContent = 'Target: ' + t.label;
}

function setStatus(text, kind) {
  $('#statusText').textContent = text;
  $('#status').className = 'status' + (kind ? ' ' + kind : '');
}

// ---------------- terminal
const ANSI = /\x1b\[[0-9;?]*[A-Za-z]/g;
function term(text, cls) {
  const out = $('#termOut');
  const span = el('span', cls || '');
  span.textContent = text.replace(ANSI, '');
  out.appendChild(span);
  while (out.childNodes.length > 3000) out.removeChild(out.firstChild);
  out.scrollTop = out.scrollHeight;
}
function showTerminal() { if (!settings.showTerminal) saveSettings({ showTerminal: true }); }
function run(cmd, cwd, onExit) {
  if (curProc) { toast('A command is still running. Press stop first.', 'err'); return; }
  showTerminal();
  term('$ ' + cmd + '\n', 'cmd');
  setStatus('Running…', 'busy');
  api.proc.run(cmd, cwd || (project && project.dir)).then((id) => { curProc = { id, onExit }; });
}
api.proc.onData(({ id, kind, data }) => {
  if (!curProc || curProc.id !== id) return;
  if (kind === 'exit') {
    const code = Number(data);
    term(code === 0 ? '✓ Finished\n\n' : '✗ Stopped with code ' + code + '\n\n', code === 0 ? 'ok' : 'err');
    setStatus(code === 0 ? 'Ready' : 'Something went wrong', code === 0 ? '' : 'error');
    const cb = curProc.onExit; curProc = null;
    cb && cb(code);
  } else term(data, kind === 'err' ? 'err' : '');
});
api.onTask((m) => term(m, 'dim'));
api.flutter.onProgress((m) => term(m, /^Error/.test(m) ? 'err' : 'dim'));

// ---------------- project & tree
async function detectKind() {
  if (!project) return;
  const d = project.dir;
  project.kind = (await api.fs.exists(join(d, 'nova-os.json'))) ? 'aosp' : (await api.fs.exists(join(d, 'pubspec.yaml'))) ? 'flutter' : (await api.fs.exists(join(d, 'index.html'))) ? 'web' : 'other';
  const label = { flutter: 'Flutter', web: 'Web', aosp: 'Android OS', other: 'Project' }[project.kind];
  renderTargets();
  $('#sbProject').innerHTML = ic('folder');
  $('#sbProject').appendChild(document.createTextNode(baseName(d) + ' · ' + label));
}
async function openProject(dir, restore) {
  closeSide();
  for (const p of [...open.keys()]) closeTab(p, true);
  project = { dir, kind: 'other' };
  expanded.clear(); fileCache = null;
  await detectKind();
  if (!(await api.fs.exists(dir))) { toast('That folder no longer exists.', 'err'); project = null; return; }
  $('#projName').textContent = baseName(dir);
  $('#termPrompt').textContent = baseName(dir) + ' $';
  const recent = [dir, ...(settings.recent || []).filter((r) => r !== dir)].slice(0, 8);
  saveSettings({ recent });
  renderRecent();
  await renderTree();
  if (restore && restore.tabs && restore.tabs.length) {
    for (const t of restore.tabs) if (await api.fs.exists(t)) await openFile(t, true);
    if (restore.active && open.has(restore.active)) await openFile(restore.active);
    if (restore.side && open.has(restore.side)) await openToSide(restore.side);
  } else {
    if (window.Designer) await Designer.prepareProject(dir);
    const design = join(dir, 'nova.design.json');
    const first = project.kind === 'aosp' ? join(dir, 'README.md') : (await api.fs.exists(design)) ? design : project.kind === 'flutter' ? join(join(dir, 'lib'), 'main.dart') : project.kind === 'web' ? join(dir, 'index.html') : null;
    if (first && await api.fs.exists(first)) await openFile(first);
  }
  await detectKind();
  if (project.kind === 'aosp') toast('Android OS project', 'info', { label: 'Open settings', run: openOs }, 8000);
  updateWelcome(); refreshPreview(); saveSession();
  setStatus('Ready');
  showView('explorer');
  if (window.GitView) GitView.refresh();
}
async function renderTree() {
  const root = $('#tree');
  const scroll = root.scrollTop;
  root.innerHTML = '';
  if (!project) { root.appendChild(el('div', 'muted small', 'Open or create a project to see its files.')).style.padding = '8px'; return; }
  const frag = document.createDocumentFragment();
  async function add(dir, depth) {
    for (const item of await api.fs.list(dir)) {
      const isOpen = item.dir && expanded.has(item.path);
      const n = el('div', 'node' + (item.path === active ? ' active' : '') + (isOpen ? ' open' : ''));
      n.style.paddingLeft = 6 + depth * 14 + 'px';
      n.innerHTML = `<span class="caret">${item.dir ? ic('chevronRight') : ''}</span>${fileIcon(item.name, item.dir, isOpen)}<span class="nm"></span>`;
      n.querySelector('.nm').textContent = item.name;
      if (!item.dir && open.has(item.path) && isDirty(item.path)) n.appendChild(el('span', 'dot'));
      n.title = relPath(item.path);
      n.onclick = () => {
        if (item.dir) { isOpen ? expanded.delete(item.path) : expanded.add(item.path); renderTree(); }
        else openFile(item.path);
      };
      n.oncontextmenu = (e) => { e.preventDefault(); e.stopPropagation(); treeMenu(e, item); };
      if (!item.dir) { n.draggable = true; n.addEventListener('dragstart', (e) => e.dataTransfer.setData('application/x-nova-path', item.path)); }
      frag.appendChild(n);
      if (isOpen) await add(item.path, depth + 1);
    }
  }
  await add(project.dir, 0);
  root.appendChild(frag);
  root.scrollTop = scroll;
}
$('#tree').oncontextmenu = (e) => { e.preventDefault(); if (project) treeMenu(e, { path: project.dir, dir: true, name: baseName(project.dir), root: true }); };

// ---------------- context menu
function menu(e, items) {
  const m = $('#ctxMenu'); m.innerHTML = '';
  for (const it of items) {
    if (it === '-') { m.appendChild(el('hr')); continue; }
    const b = el('button', it.danger ? 'danger' : '', ic(it.icon || 'info'));
    b.appendChild(document.createTextNode(it.label));
    b.onclick = () => { hideMenu(); it.run(); };
    m.appendChild(b);
  }
  m.hidden = false;
  const r = m.getBoundingClientRect();
  m.style.left = Math.min(e.clientX, innerWidth - r.width - 8) + 'px';
  m.style.top = Math.min(e.clientY, innerHeight - r.height - 8) + 'px';
}
function hideMenu() { $('#ctxMenu').hidden = true; }
document.addEventListener('mousedown', (e) => { if (!$('#ctxMenu').contains(e.target)) hideMenu(); });
function treeMenu(e, item) {
  const dir = item.dir ? item.path : dirName(item.path);
  const items = [
    { label: 'New file', icon: 'filePlus', run: () => newFile(dir) },
    { label: 'New folder', icon: 'folderPlus', run: () => newFolder(dir) },
    '-'
  ];
  if (!item.dir) items.push({ label: 'Open', icon: 'files', run: () => openFile(item.path) });
  if (!item.dir && !IMAGE_EXT.test(item.path)) items.push({ label: 'Open to the side', icon: 'split', run: () => openToSide(item.path) });
  if (!item.dir && /\.html?$/i.test(item.path)) items.push({ label: 'Run this page', icon: 'play', run: () => runWeb(relPath(item.path)) });
  items.push({ label: 'Show in Explorer', icon: 'folderOpen', run: () => api.fs.reveal(item.path) });
  items.push({ label: 'Copy path', icon: 'copy', run: () => { api.copyText(item.path); toast('Path copied', 'ok', null, 1800); } });
  if (!item.root) {
    items.push('-');
    items.push({ label: 'Rename', icon: 'edit', run: () => renameItem(item) });
    items.push({ label: 'Delete', icon: 'trash', danger: true, run: () => deleteItem(item) });
  }
  menu(e, items);
}
async function renameItem(item) {
  const name = await askName('Rename', 'Type the new name.', item.name, item.name, 'Rename');
  if (!name || name === item.name) return;
  if (/[\\/:*?"<>|]/.test(name)) return toast('A name cannot contain \\ / : * ? " < > |', 'err');
  await saveAll(true);
  const to = join(dirName(item.path), name);
  const affected = [...open.keys()].filter((p) => p === item.path || p.startsWith(item.path + sep()));
  const r = await api.fs.rename(item.path, to);
  if (r.error) return toast(r.error, 'err');
  const wasActive = active;
  for (const p of affected) closeTab(p, true);
  for (const p of affected) await openFile(to + p.slice(item.path.length), true);
  if (wasActive && affected.includes(wasActive)) await openFile(to + wasActive.slice(item.path.length));
  fileCache = null; await detectKind(); await renderTree(); refreshPreview();
  toast('Renamed to ' + name, 'ok', null, 2000);
}
async function deleteItem(item) {
  if (!(await askYes('Delete "' + item.name + '"?', 'It goes to the Recycle Bin, so you can get it back.', 'Move to Recycle Bin', true))) return;
  await api.fs.trash(item.path);
  for (const p of [...open.keys()]) if (p === item.path || p.startsWith(item.path + sep())) closeTab(p, true);
  fileCache = null; await detectKind(); await renderTree(); refreshPreview();
  toast('"' + item.name + '" moved to the Recycle Bin', 'ok', null, 2500);
}

// ---------------- editor tabs
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|svg|ico|bmp)$/i;
async function openFile(p, background) {
  if (!open.has(p)) {
    if (IMAGE_EXT.test(p) && !/\.svg$/i.test(p)) {
      open.set(p, { kind: 'image' });
    } else if (window.Designer && Designer.isDesign(p)) {
      const ok = await Designer.load(p);
      if (!ok) return;
      open.set(p, { kind: 'design' });
    } else {
      const r = await api.fs.read(p);
      if (r.binary || r.tooBig) { toast(baseName(p) + (r.binary ? ' is not a text file.' : ' is too big to open.'), 'err'); return; }
      const uri = monaco.Uri.file(p);
      const old = monaco.editor.getModel(uri); if (old) old.dispose();
      const model = monaco.editor.createModel(r.text, langFor(p), uri);
      const entry = { kind: 'text', model, saved: model.getAlternativeVersionId(), view: null };
      model.onDidChangeContent(() => { renderTabs(); markTreeDirty(); if (settings.autoSave) autoSave(p); });
      open.set(p, entry);
    }
  }
  if (background) { renderTabs(); return; }
  if (active && open.has(active) && open.get(active).kind === 'text') open.get(active).view = editor.saveViewState();
  active = p;
  const e = open.get(p);
  showSurface(e.kind);
  if (e.kind === 'text') {
    editor.setModel(e.model);
    if (e.view) editor.restoreViewState(e.view);
    editor.focus();
  } else if (e.kind === 'image') {
    const port = await api.preview.root(project.dir);
    const img = $('#imageImg');
    img.onload = () => ($('#imageInfo').textContent = baseName(p) + ' · ' + img.naturalWidth + '×' + img.naturalHeight + ' px');
    img.src = 'http://127.0.0.1:' + port + '/' + relPath(p).split('/').map(encodeURIComponent).join('/') + '?t=' + Date.now();
  } else if (e.kind === 'design') {
    Designer.show(p);
  }
  renderTabs(); renderTree(); updateWelcome(); updateStatusBar(); saveSession();
  if (/\.html?$/i.test(p) || e.kind === 'design') refreshPreview();
}
function showSurface(kind) {
  $('#editor').style.visibility = kind === 'text' ? 'visible' : 'hidden';
  $('#imageView').hidden = kind !== 'image';
  $('#designer').hidden = kind !== 'design';
  document.body.classList.toggle('designing', kind === 'design');
}
function isDirty(p) { const e = open.get(p); return !!e && e.kind === 'text' && e.model.getAlternativeVersionId() !== e.saved; }
const markTreeDirty = debounce(() => renderTree(), 400);
function renderTabs() {
  const box = $('#tabs'); box.innerHTML = '';
  for (const p of open.keys()) {
    const t = el('div', 'tab' + (p === active ? ' on' : '') + (isDirty(p) ? ' dirty' : ''));
    const ent = open.get(p);
    t.innerHTML = (ent.kind === 'design' ? `<span class="ico" style="color:#5ee6c8">${ic('design')}</span>` : ent.kind === 'image' ? `<span class="ico" style="color:#c79bff">${ic('image')}</span>` : fileIcon(baseName(p))) + '<span class="nm"></span>';
    t.querySelector('.nm').textContent = ent.kind === 'design' ? 'Designer' : baseName(p);
    t.title = relPath(p);
    if (p === side) t.classList.add('side');
    t.draggable = true;
    t.ondragstart = (e) => { e.dataTransfer.setData('application/x-nova-path', p); e.dataTransfer.effectAllowed = 'move'; };
    const x = el('button', 'x', ic('x')); x.setAttribute('aria-label', 'Close ' + baseName(p));
    x.onclick = (e) => { e.stopPropagation(); closeTab(p); };
    t.appendChild(x);
    t.onclick = () => openFile(p);
    t.onauxclick = (e) => { if (e.button === 1) closeTab(p); };
    t.oncontextmenu = (e) => { e.preventDefault(); menu(e, [
      ...(ent.kind === 'text' ? [{ label: 'Open to the side', key: 'Ctrl+\\', icon: 'split', run: () => openToSide(p) }] : []),
      { label: 'Close', icon: 'x', run: () => closeTab(p) },
      { label: 'Close others', icon: 'x', run: () => [...open.keys()].filter((q) => q !== p).forEach((q) => closeTab(q)) },
      { label: 'Close all', icon: 'x', run: () => [...open.keys()].forEach((q) => closeTab(q)) },
      '-',
      { label: 'Show in Explorer', icon: 'folderOpen', run: () => api.fs.reveal(p) },
      { label: 'Copy path', icon: 'copy', run: () => api.copyText(p) }
    ]); };
    box.appendChild(t);
    if (p === active) setTimeout(() => t.scrollIntoView({ block: 'nearest', inline: 'nearest' }), 0);
  }
  renderSideHead();
  if (!active) { $('#editor').style.visibility = 'hidden'; $('#imageView').hidden = true; $('#designer').hidden = true; document.body.classList.remove('designing'); }
}
function closeTab(p, force) {
  if (!open.has(p)) return;
  if (!force && isDirty(p)) {
    askChoice('Save changes to ' + baseName(p) + '?', 'Your changes will be lost if you close without saving.', [
      { label: 'Cancel', value: null }, { label: "Don't save", value: 'drop' }, { label: 'Save', value: 'save', kind: 'primary' },
    ]).then(async (c) => { if (!c) return; if (c === 'save') await saveFile(p); closeTab(p, true); });
    return;
  }
  if (p === side) closeSide();
  const ce = open.get(p); if (ce.model) ce.model.dispose(); open.delete(p);
  if (active === p) {
    active = [...open.keys()].pop() || null;
    if (active) openFile(active); else { editor && editor.setModel(null); updateWelcome(); updateStatusBar(); }
  }
  renderTabs(); saveSession();
}
// ---------------- split screen: a second editor on the right
let editor2 = null, side = null, focusSide = false;
function focusedPath() { return focusSide && side ? side : active; }
function focusedEditor() { return focusSide && side && editor2 ? editor2 : editor; }
function ensureEditor2() {
  if (editor2) return editor2;
  editor2 = monaco.editor.create($('#editor2'), { ...editorOptions(), model: null });
  editor2.onDidFocusEditorText(() => { focusSide = true; $('#side').classList.add('focus'); updateStatusBar(); });
  editor2.onDidChangeCursorPosition(() => { if (focusSide) updateStatusBar(); });
  return editor2;
}
async function openToSide(p) {
  if (!p) return;
  if (!open.has(p)) await openFile(p, true);
  const e = open.get(p);
  if (!e) return;
  if (e.kind !== 'text') return toast('Only code files can be opened in split screen.', 'info');
  side = p;
  ensureEditor2().setModel(e.model);
  document.body.classList.add('split');
  $('#side').hidden = false; $('#splitBar').hidden = false;
  renderSideHead();
  // keep a different file on the left if we can
  if (active === p) { const other = [...open.keys()].find((q) => q !== p && open.get(q).kind === 'text'); if (other) await openFile(other); }
  editor2.focus();
  renderTabs(); saveSession();
}
function renderSideHead() {
  if (!side) return;
  $('#sideName').textContent = baseName(side) + (isDirty(side) ? ' •' : '');
  $('#sideName').title = relPath(side);
  $('#sideIco').innerHTML = fileIcon(baseName(side));
}
function closeSide() {
  if (!side) return;
  side = null; focusSide = false;
  if (editor2) editor2.setModel(null);
  document.body.classList.remove('split');
  $('#side').hidden = true; $('#splitBar').hidden = true; $('#side').classList.remove('focus');
  if (editor && active) editor.focus();
  renderTabs(); saveSession();
}
async function swapSides() {
  if (!side || !active) return;
  const l = active, r = side;
  side = l; editor2.setModel(open.get(l).model);
  await openFile(r);
  renderSideHead(); saveSession();
}
// For index.html open style.css (or the first .css / .js next to it); otherwise another open tab.
async function companionFor(p) {
  const others = [...open.keys()].filter((q) => q !== p && open.get(q).kind === 'text');
  const dir = p.slice(0, Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\')));
  const want = /\.html?$/i.test(p) ? [/\.css$/i, /\.js$/i] : /\.css$/i.test(p) ? [/\.html?$/i, /\.js$/i] : /\.js$/i.test(p) ? [/\.html?$/i, /\.css$/i] : [];
  for (const rx of want) {
    const o = others.find((q) => rx.test(q)); if (o) return o;
    try {
      const items = await api.fs.list(dir);
      const names = (items || []).map((it) => (typeof it === 'string' ? it : it.name)).filter(Boolean);
      const pick = ['style.css', 'styles.css', 'main.css', 'index.html', 'script.js', 'main.js', 'app.js'].find((n) => rx.test(n) && names.includes(n)) || names.find((n) => rx.test(n));
      if (pick) return join(dir, pick);
    } catch {}
  }
  return others[0] || p;
}
async function toggleSplit() {
  if (side) return closeSide();
  if (!active || open.get(active).kind !== 'text') return toast('Open a code file first, then split.', 'info');
  await openToSide(await companionFor(active));
}
(function setupSplitUI() {
  $('#sideClose').onclick = closeSide;
  $('#splitBtn').onclick = toggleSplit;
  $('#sideSwap').onclick = swapSides;
  const bar = $('#splitBar'), wrap = $('#editorWrap');
  bar.onmousedown = (e) => {
    e.preventDefault(); bar.classList.add('drag');
    const r = wrap.getBoundingClientRect();
    const mv = (ev) => { const f = Math.min(0.85, Math.max(0.15, (ev.clientX - r.left) / r.width)); wrap.style.setProperty('--split', f); };
    const up = () => { bar.classList.remove('drag'); window.removeEventListener('mousemove', mv); window.removeEventListener('mouseup', up); saveSettings({ splitRatio: parseFloat(wrap.style.getPropertyValue('--split')) || 0.5 }); };
    window.addEventListener('mousemove', mv); window.addEventListener('mouseup', up);
  };
  bar.ondblclick = () => { wrap.style.setProperty('--split', 0.5); saveSettings({ splitRatio: 0.5 }); };
  // drag a tab (or a file from the explorer) onto the right half of the editor
  const drop = $('#dropSide');
  const pathFrom = (e) => e.dataTransfer.getData('application/x-nova-path');
  wrap.addEventListener('dragover', (e) => {
    if (![...e.dataTransfer.types].includes('application/x-nova-path')) return;
    e.preventDefault();
    const r = wrap.getBoundingClientRect();
    drop.hidden = false; drop.classList.toggle('near', e.clientX > r.left + r.width / 2);
  });
  wrap.addEventListener('dragleave', (e) => { if (!wrap.contains(e.relatedTarget)) drop.hidden = true; });
  wrap.addEventListener('drop', (e) => {
    const p = pathFrom(e); drop.hidden = true; if (!p) return;
    e.preventDefault();
    const r = wrap.getBoundingClientRect();
    if (e.clientX > r.left + r.width / 2) openToSide(p); else openFile(p);
  });
  document.addEventListener('dragend', () => (drop.hidden = true));
})();
async function saveFile(p, quiet) {
  const e = open.get(p); if (!e || e.kind !== 'text') return;
  const ver = e.model.getAlternativeVersionId();
  await api.fs.write(p, e.model.getValue());
  e.saved = ver;
  renderTabs(); markTreeDirty();
  if (!quiet) setStatus('Saved ' + baseName(p));
  if (project && relPath(p) === 'index.html') await detectKind();
  livePreview();
  gitSoon();
}
async function saveActive() { const p = focusedPath(); if (p) await saveFile(p); }
async function saveAll(quiet) { for (const p of open.keys()) if (isDirty(p)) await saveFile(p, true); if (!quiet) setStatus('All files saved'); }
const gitSoon = debounce(() => window.GitView && GitView.refresh(), 1500);
const autoTimers = {};
function autoSave(p) { clearTimeout(autoTimers[p]); autoTimers[p] = setTimeout(() => { if (open.has(p) && isDirty(p)) saveFile(p, true); }, 600); }
function updateWelcome() { $('#welcome').style.display = active ? 'none' : 'flex'; }
function updateStatusBar() {
  if (focusSide && side && editor2) { const pos = editor2.getPosition(); $('#sbPos').textContent = pos ? 'Ln ' + pos.lineNumber + ', Col ' + pos.column : ''; $('#sbLang').textContent = langFor(side) + ' · right'; return; }
  if (!active || !editor || open.get(active).kind !== 'text') { $('#sbPos').textContent = ''; $('#sbLang').textContent = active && open.get(active) ? { image: 'image', design: 'designer' }[open.get(active).kind] || '' : ''; return; }
  const pos = editor.getPosition();
  $('#sbPos').textContent = pos ? 'Ln ' + pos.lineNumber + ', Col ' + pos.column : '';
  $('#sbLang').textContent = langFor(active);
}
const saveSession = debounce(() => {
  if (!project) return;
  saveSettings({ session: { dir: project.dir, tabs: [...open.keys()], active, side } });
}, 500);

// ---------------- preview
function previewFile() {
  if (!project) return null;
  if (active && /\.html?$/i.test(active) && active.startsWith(project.dir)) return relPath(active);
  return project.kind === 'web' ? 'index.html' : null;
}
async function refreshPreview() {
  api.preview.bump();
  const f = $('#prevFrame'), empty = $('#prevEmpty');
  const file = previewFile();
  if (file && settings.showPreview) {
    const port = await api.preview.root(project.dir);
    f.src = 'http://127.0.0.1:' + port + '/' + file.split('/').map(encodeURIComponent).join('/') + '?nova=1&t=' + Date.now();
    f.style.display = 'block'; empty.style.display = 'none';
  } else if (!file) { f.removeAttribute('src'); f.style.display = 'none'; empty.style.display = 'flex'; }
  layoutDevice();
}
const livePreview = debounce(() => { if (active && /\.(html?|css|js|json|svg|png|jpe?g|gif)$/i.test(active)) refreshPreview(); }, 250);
function renderDevices() {
  const box = $('#devices'); box.innerHTML = '';
  for (const [id, d] of Object.entries(DEVICES)) {
    const b = el('button', id === settings.device ? 'on' : '', ic(d.icon));
    b.title = d.label; b.setAttribute('aria-label', d.label); b.setAttribute('aria-pressed', id === settings.device);
    b.onclick = () => { saveSettings({ device: id }); renderDevices(); sendTouch(); };
    box.appendChild(b);
  }
}
function layoutDevice() {
  const d = DEVICES[settings.device] || DEVICES.iphone;
  const stage = $('#stage'), dev = $('#device'), f = $('#prevFrame');
  if (!stage || !stage.clientWidth) return;
  dev.className = 'dev-' + (settings.device || 'iphone');
  const cw = stage.clientWidth - 20, ch = stage.clientHeight - 20;
  const s = Math.min((cw - 2 * d.pad) / d.w, (ch - 2 * d.pad - d.top) / d.h, 1);
  dev.style.width = Math.round(d.w * s + 2 * d.pad) + 'px';
  dev.style.height = Math.round(d.h * s + 2 * d.pad + d.top) + 'px';
  const sb = d.sb || 0; // phone status bar: the page starts below it, as in Safari / Chrome on a phone
  f.style.width = d.w + 'px'; f.style.height = (d.h - sb) + 'px';
  f.style.transform = 'scale(' + s + ')';
  f.style.marginTop = Math.round(sb * s) + 'px';
  const bar = $('#statusBar');
  bar.hidden = !sb || f.style.display !== 'block';
  if (sb) { bar.style.height = Math.round(sb * s) + 'px'; bar.style.fontSize = Math.max(7, 15 * s) + 'px'; bar.style.setProperty('--s', s); }
  $('#prevInfo').textContent = d.label + ' · ' + d.w + '×' + d.h + ' · ' + Math.round(s * 100) + '%';
}
new ResizeObserver(() => requestAnimationFrame(layoutDevice)).observe($('#stage'));

// ---------------- views
function showView(v) {
  if (document.body.classList.contains('hide-sidebar')) document.body.classList.remove('hide-sidebar');
  $$('.act[data-view]').forEach((b) => b.classList.toggle('on', b.dataset.view === v));
  $$('.view').forEach((s) => s.classList.toggle('on', s.id === 'view-' + v));
  if (v === 'search') setTimeout(() => $('#searchIn').focus(), 30);
  if (v === 'git' && window.GitView) GitView.refresh();
  if (v === 'tutor' && window.Tutor) setTimeout(() => { const i = document.getElementById('tuIn'); if (i) i.focus(); }, 30);
}
$$('.act[data-view]').forEach((b) => (b.onclick = () => {
  const on = b.classList.contains('on') && !document.body.classList.contains('hide-sidebar');
  if (on) document.body.classList.add('hide-sidebar'); else showView(b.dataset.view);
}));

// ---------------- search
let searchOpts = { caseSensitive: false, regex: false };
const doSearch = debounce(async () => {
  const q = $('#searchIn').value;
  const box = $('#searchResults'); box.innerHTML = '';
  if (!project) { $('#searchInfo').textContent = 'Open a project first.'; return; }
  if (!q) { $('#searchInfo').textContent = ''; return; }
  const res = await api.fs.search(project.dir, q, searchOpts);
  if (res.error) { $('#searchInfo').textContent = res.error; return; }
  const n = res.reduce((a, r) => a + r.matches.length, 0);
  $('#searchInfo').textContent = n ? n + ' results in ' + res.length + ' files' : 'No results';
  for (const r of res) {
    const h = el('div', 'sr-file', fileIcon(baseName(r.path)));
    h.appendChild(document.createTextNode(relPath(r.path)));
    h.appendChild(el('span', 'count', String(r.matches.length)));
    box.appendChild(h);
    for (const m of r.matches) {
      const line = el('div', 'sr-line');
      const t = m.text, a = Math.max(0, m.col - 1 - 30);
      line.appendChild(document.createTextNode((a ? '…' : '') + t.slice(a, m.col - 1).trimStart()));
      const mk = el('mark'); mk.textContent = t.substr(m.col - 1, m.len); line.appendChild(mk);
      line.appendChild(document.createTextNode(t.slice(m.col - 1 + m.len)));
      line.onclick = async () => {
        await openFile(r.path);
        editor.setSelection({ startLineNumber: m.line, startColumn: m.col, endLineNumber: m.line, endColumn: m.col + m.len });
        editor.revealLineInCenter(m.line);
      };
      box.appendChild(line);
    }
  }
}, 250);
$('#searchIn').oninput = doSearch;
for (const [id, key] of [['#searchCase', 'caseSensitive'], ['#searchRegex', 'regex']]) {
  $(id).onclick = () => { searchOpts[key] = !searchOpts[key]; $(id).setAttribute('aria-pressed', searchOpts[key]); doSearch(); };
}

// ---------------- create / welcome
function templateTile(t) {
  const b = el('button', 'tile');
  b.style.setProperty('--tc', t.color);
  b.innerHTML = `<span class="t-ico">${ic(t.icon)}</span><span><b></b><span></span></span>`;
  b.querySelector('b').textContent = t.name;
  b.querySelector('span > span').textContent = t.desc;
  b.onclick = () => newProject(t.id);
  return b;
}
function renderCreate() {
  const list = $('#createList'); list.innerHTML = '';
  TEMPLATES.forEach((t) => list.appendChild(templateTile(t)));
  const grid = $('#welcomeGrid'); grid.innerHTML = '';
  TEMPLATES.slice(0, 5).forEach((t) => grid.appendChild(templateTile(t)));
  const o = templateTile({ id: 'open', name: 'Open folder', desc: 'Continue a project you already have.', icon: 'folderOpen', color: '#5ee6c8' });
  o.onclick = openFolder; grid.appendChild(o);
}
function renderRecent() {
  const box = $('#recent'); box.innerHTML = '';
  const list = settings.recent || [];
  $('.recent-wrap').style.display = list.length ? 'flex' : 'none';
  list.forEach((r) => { const b = el('button'); b.textContent = r; b.title = r; b.onclick = () => openProject(r); box.appendChild(b); });
}

// ---------------- name dialog
// In-app question box (replaces the plain Windows confirm box). Resolves to the chosen value, or null.
function askChoice(title, text, buttons) {
  return new Promise((resolve) => {
    hideMenu();
    $('#askTitle').textContent = title; $('#askText').textContent = text || '';
    const box = $('#askBtns'); box.innerHTML = '';
    const m = $('#askModal');
    const done = (v) => { m.hidden = true; m.onmousedown = null; document.removeEventListener('keydown', key, true); resolve(v); };
    const key = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(null); } };
    let first = null;
    buttons.forEach((b) => {
      const btn = el('button', 'btn' + (b.kind ? ' ' + b.kind : '')); btn.textContent = b.label;
      btn.onclick = () => done(b.value); box.appendChild(btn);
      if (b.kind && b.kind.includes('primary')) first = btn;
    });
    m.onmousedown = (e) => { if (e.target === m) done(null); };
    document.addEventListener('keydown', key, true);
    m.hidden = false; (first || box.lastChild).focus();
  });
}
const askYes = async (title, text, ok = 'OK', danger = false) => (await askChoice(title, text, [{ label: 'Cancel', value: false }, { label: ok, value: true, kind: danger ? 'primary danger' : 'primary' }])) === true;
window.askChoice = askChoice; window.askYes = askYes;

function askName(title, hint, value = '', placeholder = '', okLabel = 'Create') {
  return new Promise((resolve) => {
    $('#nameTitle').textContent = title; $('#nameHint').textContent = hint; $('#nameOk').textContent = okLabel;
    const inp = $('#nameIn'); inp.value = value; inp.placeholder = placeholder;
    $('#nameModal').hidden = false; inp.focus();
    const dot = value.lastIndexOf('.'); inp.setSelectionRange(0, dot > 0 ? dot : value.length);
    const done = (v) => { $('#nameModal').hidden = true; $('#nameOk').onclick = $('#nameCancel').onclick = inp.onkeydown = null; resolve(v); };
    $('#nameOk').onclick = () => done(inp.value.trim());
    $('#nameCancel').onclick = () => done(null);
    inp.onkeydown = (e) => { if (e.key === 'Enter') done(inp.value.trim()); if (e.key === 'Escape') done(null); };
  });
}

// ---------------- new project / file / folder
async function newProject(kind) {
  if (kind === 'flutter' && needFlutter()) return;
  const t = TEMPLATES.find((x) => x.id === kind);
  const name = await askName('New ' + t.name.toLowerCase(), kind === 'flutter' ? 'Small letters, numbers and _ only, e.g. my_app. Next you choose where to save it.' : 'Next you choose where to save it.', '', kind === 'flutter' ? 'my_app' : 'My App');
  if (!name) return;
  if (kind === 'flutter' && !/^[a-z][a-z0-9_]*$/.test(name)) return toast('Flutter app names use small letters, numbers and _ only (e.g. my_app).', 'err');
  if (/[\\/:*?"<>|]/.test(name)) return toast('A name cannot contain \\ / : * ? " < > |', 'err');
  const parent = await api.fs.pickParent();
  if (!parent) return;
  if (kind === 'androidos') {
    const r = await api.aosp.create(parent, name);
    if (r.error) return toast(r.error, 'err');
    await openProject(r.dir);
    toast('Android OS project "' + name + '" created', 'ok');
    return openOs();
  }
  if (kind === 'flutter') {
    run('flutter create --org com.novastudio ' + name, parent, (code) => { if (code === 0) openProject(join(parent, name)); });
  } else {
    const r = await api.project.create(kind, parent, name);
    if (r.error) return toast(r.error, 'err');
    await openProject(r.dir);
    toast('Project "' + name + '" created', 'ok');
  }
}
async function newFile(dir) {
  if (needProject()) return;
  dir = dir || (active ? dirName(active) : project.dir);
  const name = await askName('New file', 'In ' + (relPath(dir) || baseName(project.dir)) + '. Use folder/name.ext to make folders too.', '', 'page.html');
  if (!name) return;
  const parts = name.split(/[\\/]/).filter(Boolean);
  let d = dir;
  for (const part of parts.slice(0, -1)) { d = join(d, part); await api.fs.newFolder(d); }
  let x = dir; expanded.add(dir); for (const part of parts.slice(0, -1)) { x = join(x, part); expanded.add(x); }
  const p = join(d, parts[parts.length - 1]);
  await api.fs.newFile(p);
  fileCache = null; await detectKind(); await renderTree(); await openFile(p);
}
async function newFolder(dir) {
  if (needProject()) return;
  dir = dir || project.dir;
  const name = await askName('New folder', 'In ' + (relPath(dir) || baseName(project.dir)) + '.', '', 'images');
  if (!name) return;
  const p = join(dir, name);
  await api.fs.newFolder(p);
  expanded.add(dir); expanded.add(p);
  await renderTree();
}
async function openFolder() { const d = await api.fs.openFolder(); if (d) openProject(d); }

// ---------------- run & build
function needProject() { if (!project) { toast('Open or create a project first.', 'err', { label: 'New project', run: () => showView('create') }); return true; } return false; }
function needFlutter() {
  if (flutterOk) return false;
  toast('Flutter is not installed yet.', 'err', { label: 'Install Flutter', run: installFlutter });
  return true;
}
function runWeb(file) {
  refreshPreview();
  api.preview.root(project.dir).then(() => api.web.run(file || previewFile() || 'index.html', baseName(project.dir)));
  setStatus('Running ' + baseName(project.dir));
}
async function doRun() {
  if (needProject()) return;
  await saveAll(true);
  if (project.kind === 'aosp') return osRun();
  if (project.kind === 'aosp') return osRun();
  if (target === 'apk' && (project.kind === 'web' || previewFile())) return droidWeb();
  if (project.kind === 'web' || previewFile()) return runWeb();
  if (project.kind === 'flutter') {
    if (needFlutter()) return;
    const dev = { web: 'chrome', apk: '', ipa: null, mac: null, linux: 'linux', exe: 'windows' }[target];
    if (dev === null) return toast('iPhone and Mac apps can\'t run on Windows. Use Build to make them in the cloud.', 'info');
    if (dev === 'windows' && settings.platform !== 'win32') return toast('Windows apps can only run on Windows.', 'err');
    if (target === 'apk' && !(await ensurePhone())) return;
    return run('flutter run' + (dev ? ' -d ' + dev : ''));
  }
  toast('This project has nothing to run yet. Add an index.html or use the terminal.', 'info');
}
async function doBuild() {
  if (needProject()) return;
  await saveAll(true);
  if (window.Designer) await Designer.flush();
  if (project.kind === 'aosp') return osBuild();
  if (project.kind !== 'other' && (target === 'ipa' || (target === 'apk' && project.kind === 'web') || (target === 'mac' && project.kind === 'flutter'))) return cloudBuild([target]);
  if (project.kind === 'flutter') return buildFlutter();
  if (project.kind === 'web') return buildWeb();
  toast('Add an index.html to build an app from this project, or start a Flutter app.', 'info');
}
function buildDone(r, what) {
  if (r.error) { term('✗ ' + r.error + '\n\n', 'err'); setStatus('Build failed', 'error'); toast('Build failed: ' + r.error, 'err'); return; }
  const where = r.file || r.exe || r.dir;
  term('✓ ' + what + ' ready: ' + where + '\n\n', 'ok');
  setStatus('Build ready');
  toast(what + ' is ready!', 'ok', { label: 'Show', run: () => api.fs.reveal(where) });
}
async function buildWeb() {
  const cfg = await getAppCfg();
  const name = cfg.name;
  showTerminal();
  setStatus('Building…', 'busy');
  if (target === 'web') { term('Copying your website to build/web…\n', 'cmd'); return buildDone(await api.web.exportWeb(project.dir), 'Website'); }
  if (target === 'exe') {
    if (settings.platform !== 'win32') { setStatus('Ready'); return toast('Windows .exe can be made on Windows only (for now).', 'err'); }
    term('Making a Windows app from your web project…\n', 'cmd');
    const r = await api.web.exportApp(project.dir, name, cfg);
    if (r.warning) term(r.warning + '\n', 'err');
    return buildDone(r, 'Windows app');
  }
  if (target === 'linux' || target === 'mac') {
    const plat = target === 'linux' ? 'linux' : 'darwin';
    term('Making a ' + (target === 'linux' ? 'Linux' : 'macOS') + ' app from your web project…\n', 'cmd');
    const r = await api.web.exportArchive(project.dir, name, plat, cfg);
    if (!r.error && target === 'mac') term('Tip: the Mac app is not signed by Apple. The READ ME inside the archive explains how to open it.\n', 'dim');
    if (!r.error && target === 'linux') term('Tip: on Linux, unpack it and run ./run.sh\n', 'dim');
    return buildDone(r, target === 'linux' ? 'Linux app' : 'Mac app');
  }
  setStatus('Ready');

}
function buildFlutter() {
  if (needFlutter()) return;
  if (target === 'exe' && settings.platform !== 'win32') return toast('Flutter Windows apps can only be built on Windows.', 'err');
  if (target === 'linux' && settings.platform !== 'linux') return toast('Flutter Linux apps can only be built on Linux (or WSL).', 'err');
  const cmd = { apk: 'flutter build apk --release', exe: 'flutter build windows --release', linux: 'flutter build linux --release', web: 'flutter build web --release' }[target];
  const out = { apk: 'build/app/outputs/flutter-apk', exe: 'build/windows/x64/runner/Release', linux: 'build/linux/x64/release/bundle', web: 'build/web' }[target];
  run(cmd, null, (code) => { if (code === 0) buildDone({ dir: fromRel(out) }, TARGETS.find((t) => t.id === target).label + ' build'); });
}
function cloudMessage() {
  toast('iPhone (.ipa) and Flutter Mac apps need a Mac. Cloud Mac building is coming in a later version.', 'info');
}

// ---------------- tools / flutter
async function checkTools() {
  flutterOk = await api.tool.check('flutter --version');
  const git = await api.tool.check('git --version');
  const info = $('#toolInfo'); info.innerHTML = '';
  const line = (ok, text) => { const d = el('div'); d.textContent = (ok ? '✓ ' : '○ ') + text; d.style.color = ok ? '' : 'var(--muted)'; info.appendChild(d); };
  line(!!flutterOk, flutterOk ? 'Flutter ready' : 'Flutter not installed');
  line(!!git, git ? 'Git ready' : 'Git not installed');
  const ds = await api.android.status();
  line(ds.ready, ds.ready ? 'Android emulator ready' : 'Android emulator not installed');
  const da = el('a'); da.textContent = ds.ready ? 'Open Android emulator' : 'Set up Android emulator'; da.onclick = openDroid; info.appendChild(da);
  if (!git) {
    const a = el('a'); a.textContent = 'Get Git (Flutter needs it)';
    a.onclick = () => api.openExternal(settings.platform === 'win32' ? 'https://git-scm.com/download/win' : 'https://git-scm.com/downloads');
    info.appendChild(a);
  }
  if (!flutterOk) {
    const b = el('button', 'btn primary'); b.style.cssText = 'margin-top:8px;width:100%;justify-content:center';
    b.textContent = installing ? 'Installing…' : 'Install Flutter'; b.disabled = installing; b.onclick = installFlutter;
    info.appendChild(b);
  }
}
async function installFlutter() {
  if (installing) return;
  installing = true; checkTools(); showTerminal();
  setStatus('Installing Flutter…', 'busy');
  toast('Installing Flutter. This can take a while, you can keep working.', 'info');
  const r = await api.flutter.install();
  installing = false;
  if (r.ok) { term('Setting up Flutter for the first time…\n', 'cmd'); run('flutter --version', null, () => { checkTools(); setStatus('Flutter ready'); toast('Flutter is ready!', 'ok'); }); }
  else { setStatus('Flutter install failed', 'error'); toast('Flutter install failed: ' + r.error, 'err'); checkTools(); }
}


// ---------------- Android emulator
let droidBusy = false, droidSt = null;
api.android.onProgress((m) => term(m, /^✗/.test(m) ? 'err' : /^✓/.test(m) ? 'ok' : /^Step|^Starting/.test(m) ? 'cmd' : 'dim'));
async function droidRefresh() {
  droidSt = await api.android.status();
  const st = droidSt;
  const row = (ok, text) => `<div class="${ok ? 'ok' : 'no'}">${ok ? '✓' : '○'} ${text}</div>`;
  $('#droidSteps').innerHTML = row(st.java, 'Java 17') + row(st.cmdline, 'Android tools') + row(st.emulator && st.adb, 'Emulator + adb') + row(st.image, 'Android 15 system') + row(st.avd, 'Virtual phone "Nova Phone"') + row(st.freeGB === null || st.freeGB >= 8, 'Free space: ' + (st.freeGB ?? '?') + ' GB');
  const devs = st.ready || st.adb ? await api.android.devices() : [];
  const list = Array.isArray(devs) ? devs : [];
  $('#droidDevices').textContent = list.length ? 'Running: ' + list.map((d) => d.model + (d.emulator ? ' (emulator)' : ' (USB phone)')).join(', ') : (st.ready ? 'No phone running yet.' : '');
  const running = list.length > 0;
  $('#droidInstall').hidden = st.ready;
  $('#droidInstall').disabled = droidBusy;
  $('#droidInstall').lastChild.textContent = droidBusy ? 'Installing… (see terminal)' : 'Install Android emulator';
  $('#droidStart').hidden = !st.ready || running;
  $('#droidStart').disabled = droidBusy;
  for (const id of ['droidStop']) $('#' + id).hidden = !list.some((d) => d.emulator);
  for (const id of ['droidWeb', 'droidApk', 'droidShot']) $('#' + id).hidden = !running;
  $('#droidNote').textContent = st.ready ? 'Tip: a phone plugged in with USB debugging on works here too.' : 'Needs about 8 GB free. On Windows, "Windows Hypervisor Platform" must be turned on for the emulator to be fast.';
  return st;
}
async function openDroid() { $('#droidModal').hidden = false; await droidRefresh(); }
async function droidInstall() {
  if (droidBusy) return;
  droidBusy = true; showTerminal(); droidRefresh();
  setStatus('Installing the Android emulator…', 'busy');
  toast('Installing the Android emulator (~5 GB). You can keep working.', 'info');
  const r = await api.android.install({});
  droidBusy = false;
  if (r.error) { setStatus('Android install failed', 'error'); toast('Android install failed: ' + r.error, 'err'); }
  else { setStatus('Android emulator ready'); toast('Android emulator installed!', 'ok', { label: 'Start', run: droidStart }); checkTools(); }
  droidRefresh();
}
async function droidStart(opts) {
  if (droidBusy) return;
  droidBusy = true; showTerminal(); droidRefresh();
  setStatus('Starting Android…', 'busy');
  const r = await api.android.start(opts || {});
  droidBusy = false;
  if (r.error) { setStatus('Android did not start', 'error'); toast(r.error, 'err'); }
  else setStatus('Android is running');
  droidRefresh();
  return !r.error;
}
async function ensurePhone() {
  const devs = await api.android.devices();
  if (Array.isArray(devs) && devs.length) return true;
  const st = await api.android.status();
  if (!st.ready) { openDroid(); toast('Install the Android emulator first.', 'info'); return false; }
  return droidStart();
}
async function droidWeb() {
  if (needProject()) return;
  if (!previewFile()) return toast('Open a web project or an .html file first.', 'info');
  if (!(await ensurePhone())) return;
  await saveAll(true);
  const port = await api.preview.root(project.dir);
  const file = previewFile();
  const r = await api.android.openUrl('http://127.0.0.1:' + port + '/' + (file === 'index.html' ? '' : file.split('/').map(encodeURIComponent).join('/')));
  if (r.error) toast(r.error, 'err'); else { term('📱 Opened ' + r.url + ' on Android\n', 'ok'); setStatus('Open on Android'); }
}
async function droidApk(file) {
  if (!(await ensurePhone())) return;
  let apk = typeof file === 'string' ? file : null;
  if (!apk && project) apk = await api.android.findApk(project.dir);
  if (!apk) {
    const picked = await api.fs.pickFiles(project ? join(project.dir, 'build') : undefined);
    apk = (picked || []).find((f) => /\.apk$/i.test(f));
  }
  if (!apk) return toast('No .apk yet. Build one first (target Android → Build).', 'info');
  const cfg = project ? await getAppCfg().catch(() => ({})) : {};
  showTerminal();
  const r = await api.android.installApk(apk, cfg && cfg.id);
  if (r.error) toast(r.error, 'err'); else toast('App installed on Android', 'ok');
}
async function droidShot() {
  const r = await api.android.screenshot();
  if (r.error) return toast(r.error, 'err');
  toast('Screenshot saved', 'ok', { label: 'Show', run: () => api.fs.reveal(r.file) });
}
$('#droidClose').onclick = () => ($('#droidModal').hidden = true);
$('#droidInstall').onclick = droidInstall;
$('#droidStart').onclick = () => droidStart();
$('#droidStop').onclick = async () => { await api.android.stop(); setTimeout(droidRefresh, 1500); };
$('#droidWeb').onclick = droidWeb;
$('#droidApk').onclick = () => droidApk();
$('#droidShot').onclick = droidShot;


// ---------------- Android OS (AOSP) projects
let osCfg = null, osWpImg = null, osAnim = 0, osCheckRes = null;
const OS_W = 1080, OS_H = 2400, OS_FPS = 30, OS_FRAMES = 30;
function osCfgPath() { return join(project.dir, 'nova-os.json'); }
async function osLoad() { const r = await api.fs.read(osCfgPath()); osCfg = JSON.parse(r.text); return osCfg; }
function hexA(hex, a) { const n = parseInt((hex || '#5ee6c8').slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; }
function drawBoot(ctx, w, h, t, c) {
  ctx.fillStyle = c.background || '#05070a'; ctx.fillRect(0, 0, w, h);
  const cx = w / 2, cy = h * 0.46, k = w / 1080;
  const pulse = 0.5 + 0.5 * Math.sin(t * Math.PI * 2);
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, 520 * k);
  g.addColorStop(0, hexA(c.accent, 0.22 + 0.18 * pulse)); g.addColorStop(1, hexA(c.accent, 0));
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  ctx.save();
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const text = (c.bootText || c.name || 'Android').slice(0, 24);
  let fs = 150 * k; ctx.font = `800 ${fs}px "Segoe UI", system-ui, sans-serif`;
  while (ctx.measureText(text).width > w * 0.84 && fs > 30) { fs -= 6 * k; ctx.font = `800 ${fs}px "Segoe UI", system-ui, sans-serif`; }
  ctx.shadowColor = c.accent; ctx.shadowBlur = (30 + 40 * pulse) * k;
  ctx.fillStyle = '#ffffff'; ctx.fillText(text, cx, cy);
  ctx.restore();
  // spinner
  const r = 46 * k, sy = cy + 260 * k, a0 = t * Math.PI * 2;
  ctx.lineWidth = 9 * k; ctx.lineCap = 'round';
  ctx.strokeStyle = hexA(c.accent, 0.18); ctx.beginPath(); ctx.arc(cx, sy, r, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = c.accent; ctx.beginPath(); ctx.arc(cx, sy, r, a0, a0 + Math.PI * 0.6); ctx.stroke();
  ctx.fillStyle = hexA('#ffffff', 0.45); ctx.textAlign = 'center';
  ctx.font = `500 ${34 * k}px "Segoe UI", system-ui, sans-serif`;
  ctx.fillText('v' + (c.version || '1.0'), cx, h - 140 * k);
}
function drawWallpaper(ctx, w, h, c) {
  if (osWpImg) {
    const s = Math.max(w / osWpImg.naturalWidth, h / osWpImg.naturalHeight);
    const iw = osWpImg.naturalWidth * s, ih = osWpImg.naturalHeight * s;
    ctx.drawImage(osWpImg, (w - iw) / 2, (h - ih) / 2, iw, ih);
    return;
  }
  const k = w / 1080;
  ctx.fillStyle = c.background || '#05070a'; ctx.fillRect(0, 0, w, h);
  const blob = (x, y, r, a) => { const g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, hexA(c.accent, a)); g.addColorStop(1, hexA(c.accent, 0)); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h); };
  blob(w * 0.15, h * 0.2, 900 * k, 0.55); blob(w * 0.9, h * 0.62, 800 * k, 0.35); blob(w * 0.4, h * 1.02, 900 * k, 0.4);
  ctx.strokeStyle = hexA('#ffffff', 0.05); ctx.lineWidth = 2 * k;
  for (let i = 0; i < 9; i++) { ctx.beginPath(); ctx.arc(w * 0.5, h * 0.55, (180 + i * 120) * k, 0, Math.PI * 2); ctx.stroke(); }
}
function osReadForm() {
  const v = (id) => $('#' + id).value.trim();
  Object.assign(osCfg, { name: v('osName') || osCfg.name, version: v('osVersion') || '1.0', brand: v('osBrand') || v('osName'), model: v('osModel') || v('osName') + ' Phone',
    manufacturer: v('osBrand') || v('osName'), language: v('osLang'), timezone: v('osTz'), accent: v('osAccent'), background: v('osBg'), bootText: v('osBoot') || v('osName') });
}
function osPreview() {
  if (!osCfg || $('#osModal').hidden) { cancelAnimationFrame(osAnim); return; }
  osReadForm();
  const bc = $('#osBootCv').getContext('2d');
  drawBoot(bc, 270, 600, (performance.now() / 1500) % 1, osCfg);
  drawWallpaper($('#osWpCv').getContext('2d'), 270, 600, osCfg);
  osAnim = requestAnimationFrame(osPreview);
}
function osRenderApps() {
  const box = $('#osApps'); box.innerHTML = '';
  if (!osCfg.apps.length) { box.appendChild(el('div', 'muted small', 'No extra apps. Add .apk files (for example apps you built with Nova Studio).')); return; }
  osCfg.apps.forEach((a, i) => {
    const row = el('div', 'app', ic('phone') + '<span></span>');
    row.querySelector('span').textContent = a.name + '  ·  ' + a.file;
    const x = el('button', '', ic('x')); x.title = 'Remove'; x.onclick = () => { osCfg.apps.splice(i, 1); osRenderApps(); };
    row.appendChild(x); box.appendChild(row);
  });
}
async function osRenderCheck() {
  const box = $('#osCheck');
  box.innerHTML = '<span class="muted small">Checking your computer…</span>';
  const r = osCheckRes = await api.aosp.check();
  box.innerHTML = '';
  const line = (cls, t) => box.appendChild(el('div', cls, t));
  if (r.ramGB) line('muted', `Builds on ${r.where}: ${r.ramGB} GB memory · ${r.cores} CPU cores · ${r.freeGB ?? '?'} GB free`);
  for (const p of r.problems || []) line('bad', '✗ ' + p);
  for (const w of r.warnings || []) line('warn', '⚠ ' + w);
  if (r.canBuild) line('good', '✓ This computer can build Android. The first build takes 3–8 hours and downloads ~100 GB.');
  const fixes = el('div', 'fixes');
  const fx = (label, fn) => { const b = el('button', 'btn', label); b.onclick = fn; fixes.appendChild(b); };
  if (r.fix === 'wsl' || r.fix === 'ubuntu') fx('Install WSL + Ubuntu', async () => { await api.aosp.fix('wsl'); toast('Windows will ask for permission. Restart the computer when it is done, then open Ubuntu once to make a user.', 'info', null, 12000); });
  if (r.fixRam) fx('Let WSL use more memory', async () => { const x = await api.aosp.fix('ram', r.fixRam); if (x.ok) { toast('WSL can now use ' + x.memory + ' GB.', 'ok'); osRenderCheck(); } else toast(x.error, 'err'); });
  if (settings.platform === 'win32' && r.wsl && r.wsl.installed) fx('Open Ubuntu terminal', () => api.aosp.fix('terminal'));
  if (fixes.children.length) box.appendChild(fixes);
}
async function openOs() {
  if (needProject()) return;
  if (project.kind !== 'aosp') return toast('This is not an Android OS project. Make one with New project → Android OS.', 'info');
  await osLoad();
  osCfg.apps = osCfg.apps || [];
  const set = (id, v) => ($('#' + id).value = v || '');
  set('osName', osCfg.name); set('osVersion', osCfg.version); set('osBrand', osCfg.brand); set('osModel', osCfg.model);
  set('osLang', osCfg.language || 'lt-LT'); set('osTz', osCfg.timezone || 'Europe/Vilnius');
  set('osAccent', osCfg.accent || '#5ee6c8'); set('osBg', osCfg.background || '#05070a'); set('osBoot', osCfg.bootText || osCfg.name);
  await osLoadWallpaper();
  osRenderApps();
  $('#osMsg').textContent = '';
  $('#osModal').hidden = false;
  cancelAnimationFrame(osAnim); osPreview();
  osRenderCheck();
}
async function osLoadWallpaper() {
  osWpImg = null; $('#osWpName').textContent = 'made from your colours';
  if (!osCfg.wallpaper) return;
  const url = await api.aosp.readImage(project.dir, osCfg.wallpaper);
  if (!url) return;
  await new Promise((res) => { const im = new Image(); im.onload = () => { osWpImg = im; res(); }; im.onerror = res; im.src = url; });
  $('#osWpName').textContent = osCfg.wallpaper;
}
const b64 = (cv) => cv.toDataURL('image/png').split(',')[1];
async function osSave(quiet) {
  if (!osCfg) await osLoad();
  if (!$('#osModal').hidden) osReadForm();
  await api.fs.write(osCfgPath(), JSON.stringify(osCfg, null, 2) + '\n');
  $('#osMsg').textContent = 'Making the boot animation…';
  const cv = document.createElement('canvas'); cv.width = OS_W; cv.height = OS_H;
  const ctx = cv.getContext('2d');
  const frames = [];
  for (let i = 0; i < OS_FRAMES; i++) { drawBoot(ctx, OS_W, OS_H, i / OS_FRAMES, osCfg); frames.push(b64(cv)); if (i % 9 === 0) await new Promise((r) => setTimeout(r)); }
  drawWallpaper(ctx, OS_W, OS_H, osCfg);
  const r = await api.aosp.generate(project.dir, { wallpaper: b64(cv), boot: { w: OS_W, h: OS_H, fps: OS_FPS, frames } });
  $('#osMsg').textContent = r.error ? '✗ ' + r.error : '✓ Saved';
  if (r.error) toast(r.error, 'err'); else if (!quiet) toast('Android OS settings saved', 'ok');
  fileCache = null; renderTree();
  return !r.error;
}
async function osBuild() {
  if (needProject() || project.kind !== 'aosp') return;
  if (!(await osSave(true))) return;
  const chk = osCheckRes || await api.aosp.check();
  if (!chk.canBuild) { if ($('#osModal').hidden) await openOs(); else await osRenderCheck(); return toast('This computer cannot build Android yet – see the check in Android OS settings.', 'err', null, 8000); }
  $('#osModal').hidden = true;
  const cmd = await api.aosp.buildCommand(project.dir);
  toast('Android build started. The first time it takes hours – Nova Studio can stay open in the background.', 'info', null, 9000);
  run(cmd, null, (code) => {
    if (code === 0) { setStatus('Android OS ready'); toast('Your Android is built!', 'ok', { label: 'Run', run: osRun }); }
    else if (code === 3) { setStatus('Build tools missing', 'error'); toast('Install the missing Linux tools (the command is in the terminal), then press Build again.', 'err', settings.platform === 'win32' ? { label: 'Open Ubuntu', run: () => api.aosp.fix('terminal') } : null, 15000); }
    else setStatus('Android build stopped', 'error');
  });
}
async function osRun() {
  if (needProject() || project.kind !== 'aosp') return;
  const img = await api.aosp.prepareImage(project.dir);
  if (img.error) return toast(img.error, 'info');
  const st = await api.android.status();
  if (!st.ready) { openDroid(); return toast('Install the Android emulator first – your Android runs inside it.', 'info'); }
  term('Starting your Android from ' + img.sysdir + '\n', 'cmd');
  droidStart({ system: img.sysdir });
}
$('#osClose').onclick = () => { osReadForm(); $('#osModal').hidden = true; };
$('#osSave').onclick = () => osSave();
$('#osBuild').onclick = osBuild;
$('#osRun').onclick = () => { $('#osModal').hidden = true; osRun(); };
$('#osWpPick').onclick = async () => { const rel = await api.aosp.pickWallpaper(project.dir); if (rel) { osCfg.wallpaper = rel; await osLoadWallpaper(); } };
$('#osWpReset').onclick = () => { delete osCfg.wallpaper; osWpImg = null; $('#osWpName').textContent = 'made from your colours'; };
$('#osAddApk').onclick = async () => {
  for (const f of await api.aosp.pickApks()) {
    const r = await api.aosp.addApk(project.dir, f);
    if (r.error) { toast(r.error, 'err'); continue; }
    if (!osCfg.apps.some((a) => a.file === r.file)) osCfg.apps.push({ name: baseName(f).replace(/\.apk$/i, ''), file: r.file });
  }
  osRenderApps();
};

// ---------------- command palette
function commands() {
  return [
    { label: 'Run', key: 'F5', icon: 'play', run: doRun },
    { label: 'Build ' + TARGETS.find((t) => t.id === target).out, key: 'Ctrl+Shift+B', icon: 'hammer', run: doBuild },
    { label: 'Check for updates', icon: 'cloud', run: () => api.updateNow() },
    ...TARGETS.map((t) => ({ label: 'Target: ' + t.label, icon: 'hammer', run: () => { target = t.id; renderTargets(); } })),
    { label: 'New file', key: 'Ctrl+N', icon: 'filePlus', run: () => newFile() },
    { label: 'New folder', icon: 'folderPlus', run: () => newFolder() },
    ...TEMPLATES.map((t) => ({ label: 'New project: ' + t.name, icon: t.icon, run: () => newProject(t.id) })),
    { label: 'Open folder', key: 'Ctrl+O', icon: 'folderOpen', run: openFolder },
    { label: 'Save', key: 'Ctrl+S', icon: 'save', run: saveActive },
    { label: 'Save all', key: 'Ctrl+Shift+S', icon: 'save', run: () => saveAll() },
    { label: 'Close tab', key: 'Ctrl+W', icon: 'x', run: () => active && closeTab(active) },
    { label: 'Split editor (two files side by side)', key: 'Ctrl+\\', icon: 'split', run: toggleSplit },
    { label: 'Split: HTML + CSS', icon: 'split', run: async () => { if (!project) return; const h = join(project.dir, 'index.html'); if (!(await api.fs.exists(h))) return toast('No index.html in this project.', 'info'); await openFile(h); await openToSide(await companionFor(h)); } },
    { label: 'Split: swap sides', icon: 'swap', run: swapSides },
    { label: 'Split: close', icon: 'x', run: closeSide },
    { label: 'Search in project', key: 'Ctrl+Shift+F', icon: 'search', run: () => showView('search') },
    { label: 'Format document', key: 'Shift+Alt+F', icon: 'edit', run: () => focusedEditor() && focusedEditor().getAction('editor.action.formatDocument').run() },
    { label: 'Toggle sidebar', key: 'Ctrl+B', icon: 'files', run: () => document.body.classList.toggle('hide-sidebar') },
    { label: 'Toggle terminal', key: 'Ctrl+`', icon: 'terminal', run: () => saveSettings({ showTerminal: !settings.showTerminal }) },
    { label: 'Toggle live preview', icon: 'eye', run: () => { saveSettings({ showPreview: !settings.showPreview }); refreshPreview(); } },
    { label: 'Toggle auto save', icon: 'save', run: () => saveSettings({ autoSave: !settings.autoSave }) },
    { label: 'Toggle minimap', icon: 'layout', run: () => saveSettings({ minimap: !settings.minimap }) },
    { label: 'Toggle word wrap', key: 'Alt+Z', icon: 'layout', run: () => saveSettings({ wordWrap: !settings.wordWrap }) },
    ...Object.entries(DEVICES).map(([id, d]) => ({ label: 'Preview device: ' + d.label, icon: d.icon, run: () => { saveSettings({ device: id }); renderDevices(); } })),
    { label: 'Open preview in a window', icon: 'external', run: () => project && runWeb() },
    ...['Glass', 'Dark', 'Light'].map((t) => ({ label: 'Theme: ' + t, icon: 'moon', run: () => saveSettings({ theme: t }) })),
    { label: 'Settings', key: 'Ctrl+,', icon: 'gear', run: openSettings },
    { label: 'Zoom in', key: 'Ctrl+=', icon: 'search', run: () => zoom(0.1) },
    { label: 'Zoom out', key: 'Ctrl+-', icon: 'search', run: () => zoom(-0.1) },
    { label: 'Reset zoom', key: 'Ctrl+0', icon: 'search', run: () => saveSettings({ zoom: 1 }) },
    { label: 'Install Flutter', icon: 'flutter', run: installFlutter },
    { label: 'Android emulator…', icon: 'android', run: openDroid },
    { label: 'Android OS settings (name, wallpaper, boot animation, apps)', icon: 'android', run: openOs },
    { label: 'Android OS: build', icon: 'android', run: osBuild },
    { label: 'Android OS: run in emulator', icon: 'android', run: osRun },
    { label: 'Android: start phone', icon: 'android', run: () => droidStart() },
    { label: 'Android: open my site on the phone', icon: 'android', run: droidWeb },
    { label: 'Android: install my .apk', icon: 'android', run: () => droidApk() },
    { label: 'Android: screenshot', icon: 'android', run: droidShot },
    { label: 'Cloud build: iPhone (.ipa)', icon: 'cloud', run: () => !needProject() && cloudBuild(['ipa']) },
    { label: 'Cloud build: Android (.apk)', icon: 'cloud', run: () => !needProject() && cloudBuild(['apk']) },
    { label: 'Cloud build: iPhone + Android', icon: 'cloud', run: () => !needProject() && cloudBuild(['ipa', 'apk']) },
    { label: 'Connect GitHub', icon: 'cloud', run: openGhModal },
    { label: 'Inspect element in preview', icon: 'cursor', run: () => setInspect(true) },
    { label: 'Preview on your phone (QR)', icon: 'qr', run: openPhone },
    { label: 'App settings: name, version, icon', icon: 'appset', run: openAppSettings },
    { label: 'Publish to GitHub…', icon: 'cloud', run: openPublish },
    { label: 'Git: open', key: 'Ctrl+Shift+G', icon: 'git', run: () => showView('git') },
    { label: 'Show project in Explorer', icon: 'folderOpen', run: () => project && api.fs.reveal(project.dir) },
    { label: 'Clear terminal', icon: 'trash', run: () => ($('#termOut').innerHTML = '') },
    { label: 'Toggle high-quality glass', icon: 'sparkle', run: () => saveSettings({ glassFx: settings.glassFx === false }) },
    ...(window.Tutor ? Tutor.commands() : []),
    ...[['nova', 'Nova glow'], ['acrylic', 'Windows acrylic'], ['mica', 'Windows mica']].map(([v, n]) => ({ label: 'Glass type: ' + n, icon: 'sparkle', run: () => saveSettings({ glassMaterial: v, theme: 'Glass' }) }))
  ];
}
function fuzzy(q, s) {
  if (!q) return { score: 1, idx: [] };
  const ql = q.toLowerCase(), sl = s.toLowerCase();
  const sub = sl.indexOf(ql);
  if (sub >= 0) return { score: 1000 - sub - s.length * 0.1, idx: [...Array(q.length).keys()].map((i) => i + sub) };
  let j = 0; const idx = []; let gaps = 0;
  for (let i = 0; i < sl.length && j < ql.length; i++) { if (sl[i] === ql[j]) { idx.push(i); j++; } else if (idx.length) gaps++; }
  return j === ql.length ? { score: 500 - gaps - s.length * 0.1, idx } : null;
}
function highlight(s, idx) {
  const set = new Set(idx); let out = '';
  for (let i = 0; i < s.length; i++) { const c = s[i].replace(/[&<>"]/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m])); out += set.has(i) ? '<b>' + c + '</b>' : c; }
  return out;
}
let palItems = [], palSel = 0;
async function openPalette(mode) {
  const p = $('#palette'), inp = $('#palIn');
  p.hidden = false;
  inp.value = mode === 'cmd' ? '>' : '';
  inp.placeholder = 'Type a file name, or > for commands';
  if (project && !fileCache) fileCache = await api.fs.allFiles(project.dir);
  inp.focus(); renderPalette();
}
function closePalette() { $('#palette').hidden = true; if (editor && active) editor.focus(); }
function renderPalette() {
  const v = $('#palIn').value;
  const list = $('#palList'); list.innerHTML = '';
  if (v.startsWith('>')) {
    const q = v.slice(1).trim();
    palItems = commands().map((c) => ({ c, m: fuzzy(q, c.label) })).filter((x) => x.m).sort((a, b) => b.m.score - a.m.score).slice(0, 60)
      .map(({ c, m }) => ({ icon: c.icon, main: highlight(c.label, m.idx), sub: c.key || '', run: c.run }));
  } else {
    const q = v.trim();
    const files = fileCache || [];
    palItems = files.map((f) => ({ f, m: fuzzy(q, f) })).filter((x) => x.m).sort((a, b) => b.m.score - a.m.score).slice(0, 60)
      .map(({ f, m }) => ({ icon: 'files', main: highlight(f, m.idx), sub: '', run: () => openFile(fromRel(f)) }));
    if (!project) palItems = [{ icon: 'info', main: 'Open a project to search its files. Type &gt; for commands.', sub: '', run: () => {} }];
  }
  palSel = 0;
  if (!palItems.length) { list.appendChild(el('div', 'pal-empty', 'Nothing found')); return; }
  palItems.forEach((it, i) => {
    const row = el('div', 'pal-item' + (i === 0 ? ' sel' : ''), ic(it.icon) + `<span class="p-main">${it.main}</span><span class="p-sub"></span>`);
    row.querySelector('.p-sub').textContent = it.sub;
    row.setAttribute('role', 'option');
    row.onmousemove = () => selPal(i);
    row.onclick = () => { closePalette(); it.run(); };
    list.appendChild(row);
  });
}
function selPal(i) {
  const rows = $$('.pal-item'); if (!rows.length) return;
  palSel = (i + rows.length) % rows.length;
  rows.forEach((r, k) => r.classList.toggle('sel', k === palSel));
  rows[palSel].scrollIntoView({ block: 'nearest' });
}
$('#palIn').oninput = renderPalette;
$('#palIn').onkeydown = (e) => {
  if (e.key === 'ArrowDown') { e.preventDefault(); selPal(palSel + 1); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); selPal(palSel - 1); }
  else if (e.key === 'Enter') { e.preventDefault(); const it = palItems[palSel]; closePalette(); it && it.run(); }
  else if (e.key === 'Escape') closePalette();
};
$('#palette').onmousedown = (e) => { if (e.target.id === 'palette') closePalette(); };
$('#cmdBar').onclick = () => openPalette('files');

// ---------------- settings dialog
function openSettings() {
  const th = $('#setTheme'); th.innerHTML = '';
  ['Glass', 'Dark', 'Light'].forEach((t) => { const b = el('button', t === settings.theme ? 'on' : ''); b.textContent = t; b.onclick = () => { saveSettings({ theme: t }); openSettings(); }; th.appendChild(b); });
  $('#setMaterial').value = settings.glassMaterial || 'nova';
  $('#setGlassFx').checked = settings.glassFx !== false;
  $('#setGlass').value = settings.glass;
  $('#setZoom').value = settings.zoom || 1;
  $('#setFont').value = settings.fontSize;
  $('#setWinBtns').value = settings.windowButtons;
  $('#setUpdates').checked = settings.updateCheck !== false;
  $('#setPreview').checked = settings.showPreview;
  $('#setTerminal').checked = settings.showTerminal;
  $('#setAutoSave').checked = settings.autoSave;
  $('#setMinimap').checked = settings.minimap;
  $('#setWrap').checked = settings.wordWrap;
  $('#setGpu').checked = !!settings.gpu;
  $('#glassNote').textContent = settings.glassSupported ? 'Nova glow works everywhere. The Windows see-through types are experimental: on some PCs Windows turns them off after a few seconds.' : 'See-through glass needs Windows 11 (22H2 or newer). Nova glow works on every PC.';
  renderSwatches();
  $('#settingsModal').hidden = false;
}
function renderSwatches() {
  const box = $('#swatches'); box.innerHTML = '';
  ACCENTS.forEach((c) => {
    const b = el('button'); b.style.background = c; b.setAttribute('aria-label', 'Accent ' + c);
    if (c.toLowerCase() === settings.accent.toLowerCase()) b.className = 'on';
    b.onclick = () => { saveSettings({ accent: c }); renderSwatches(); };
    box.appendChild(b);
  });
  const custom = el('input'); custom.type = 'color'; custom.value = settings.accent; custom.title = 'Your own colour';
  custom.oninput = () => saveSettings({ accent: custom.value });
  box.appendChild(custom);
}
$('#setMaterial').onchange = (e) => saveSettings({ glassMaterial: e.target.value });
$('#setGlassFx').onchange = (e) => saveSettings({ glassFx: e.target.checked });
// a soft light follows the mouse over the glass panels
(function glassLight() {
  const cards = ['#activity', '#sidebar', '#editorCard', '#terminal', '#preview'].map((q) => $(q)).filter(Boolean);
  let raf = 0, ev = null;
  document.addEventListener('pointermove', (e) => { ev = e; if (raf || !document.body.classList.contains('glass-hq')) return; raf = requestAnimationFrame(() => { raf = 0; for (const c of cards) { const r = c.getBoundingClientRect(); c.style.setProperty('--mx', ev.clientX - r.left + 'px'); c.style.setProperty('--my', ev.clientY - r.top + 'px'); } }); }, { passive: true });
})();
$('#setGlass').oninput = (e) => saveSettings({ glass: Number(e.target.value) });
$('#setZoom').onchange = (e) => saveSettings({ zoom: Number(e.target.value) });
$('#setFont').oninput = (e) => saveSettings({ fontSize: Number(e.target.value) });
$('#setWinBtns').onchange = (e) => saveSettings({ windowButtons: e.target.value });
$('#setUpdates').onchange = (e) => saveSettings({ updateCheck: e.target.checked });
$('#setPreview').onchange = (e) => { saveSettings({ showPreview: e.target.checked }); refreshPreview(); };
$('#setTerminal').onchange = (e) => saveSettings({ showTerminal: e.target.checked });
$('#setAutoSave').onchange = (e) => saveSettings({ autoSave: e.target.checked });
$('#setMinimap').onchange = (e) => saveSettings({ minimap: e.target.checked });
$('#setWrap').onchange = (e) => saveSettings({ wordWrap: e.target.checked });
$('#setGpu').onchange = (e) => { saveSettings({ gpu: e.target.checked }); toast('Restart Nova Studio to apply this.', 'info', { label: 'Restart now', run: async () => { await saveAll(true); await api.settings.set(settings); api.restart(); } }); };
$('#settingsClose').onclick = () => ($('#settingsModal').hidden = true);
$('#settingsModal').onmousedown = (e) => { if (e.target.id === 'settingsModal') $('#settingsModal').hidden = true; };
function zoom(d) { saveSettings({ zoom: Math.min(1.5, Math.max(0.7, Math.round(((settings.zoom || 1) + d) * 100) / 100)) }); }

// ---------------- resizers
function resizer(id, onMove, onDone) {
  const r = $(id);
  r.onmousedown = (e) => {
    e.preventDefault(); r.classList.add('drag');
    document.body.style.cursor = getComputedStyle(r).cursor;
    $('#prevFrame').style.pointerEvents = 'none';
    const mv = (ev) => onMove(ev);
    const up = () => { r.classList.remove('drag'); document.body.style.cursor = ''; $('#prevFrame').style.pointerEvents = ''; removeEventListener('mousemove', mv); removeEventListener('mouseup', up); onDone(); };
    addEventListener('mousemove', mv); addEventListener('mouseup', up);
  };
}
const z = () => settings.zoom || 1;
resizer('#sideResizer', (e) => { settings.sideW = Math.max(180, Math.min(480, e.clientX / z() - 50)); document.documentElement.style.setProperty('--side-w', settings.sideW + 'px'); }, () => saveSettings({}));
resizer('#prevResizer', (e) => { settings.prevW = Math.max(240, Math.min(900, innerWidth / z() - e.clientX / z())); document.documentElement.style.setProperty('--prev-w', settings.prevW + 'px'); layoutDevice(); }, () => saveSettings({}));
resizer('#panelResizer', (e) => { settings.termH = Math.max(90, Math.min(innerHeight / z() - 200, innerHeight / z() - e.clientY / z() - 26)); document.documentElement.style.setProperty('--term-h', settings.termH + 'px'); }, () => saveSettings({}));

// ---------------- wiring
$('#runBtn').onclick = doRun;
$('#buildBtn').onclick = doBuild;
$('#settingsBtn').onclick = openSettings;
$('#themeQuick').onclick = () => saveSettings({ theme: { Glass: 'Dark', Dark: 'Light', Light: 'Glass' }[settings.theme] });
$('#newFileBtn').onclick = () => newFile(project && project.dir);
$('#newFolderBtn').onclick = () => newFolder();
$('#refreshBtn').onclick = async () => { fileCache = null; await detectKind(); renderTree(); };
$('#collapseBtn').onclick = () => { expanded.clear(); renderTree(); };
$('#termClear').onclick = () => ($('#termOut').innerHTML = '');
$('#termStop').onclick = () => {
  if (curProc) {
    const id = curProc.id; api.proc.kill(id);
    // if the program never reports back, free the terminal anyway
    setTimeout(() => { if (curProc && curProc.id === id) { curProc = null; term('■ Stopped\n\n', 'err'); setStatus('Ready'); } }, 1500);
  } if (cloudBusy) { api.gh.cancel(); term('Cancelling cloud build…\n', 'err'); } };
$('#termHide').onclick = () => saveSettings({ showTerminal: false });
$('#prevReload').onclick = refreshPreview;
$('#prevPop').onclick = () => { if (!needProject()) runWeb(); };
$('#sbSave').onclick = () => saveSettings({ autoSave: !settings.autoSave });
const termHistory = []; let hIdx = 0;
$('#termIn').onkeydown = (e) => {
  if (e.key === 'ArrowUp' && termHistory.length) { hIdx = Math.max(0, hIdx - 1); e.target.value = termHistory[hIdx]; e.preventDefault(); return; }
  if (e.key === 'ArrowDown' && termHistory.length) { hIdx = Math.min(termHistory.length, hIdx + 1); e.target.value = termHistory[hIdx] || ''; e.preventDefault(); return; }
  if (e.key !== 'Enter') return;
  const v = e.target.value; e.target.value = '';
  if (curProc) { api.proc.input(curProc.id, v + '\n'); term(v + '\n', 'cmd'); return; }
  if (!v.trim()) return;
  if (v.trim() === 'clear' || v.trim() === 'cls') { $('#termOut').innerHTML = ''; return; }
  termHistory.push(v.trim()); hIdx = termHistory.length;
  run(v.trim());
};
// shortcuts (capture phase so the editor does not swallow them)
document.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase(), c = e.ctrlKey || e.metaKey, s = e.shiftKey;
  const act = (fn) => { e.preventDefault(); e.stopPropagation(); fn(); };
  if (c && s && k === 'p') return act(() => openPalette('cmd'));
  if (c && !s && k === 'p') return act(() => openPalette('files'));
  if (c && s && k === 'f') return act(() => showView('search'));
  if (c && s && k === 'e') return act(() => showView('explorer'));
  if (c && s && k === 'g') return act(() => showView('git'));
  if (c && s && k === 't') return act(() => showView('tutor'));
  if (c && s && k === 'b') return act(doBuild);
  if (c && s && k === 's') return act(() => saveAll());
  if (c && !s && k === 's') return act(saveActive);
  if (c && !s && k === 'o') return act(openFolder);
  if (c && !s && k === 'n') return act(() => newFile());
  if (c && !s && k === 'w') return act(() => { const p = focusedPath(); if (p) closeTab(p); });
  if (c && !s && (k === '\\' || e.code === 'Backslash')) return act(toggleSplit);
  if (c && !s && k === 'b') return act(() => document.body.classList.toggle('hide-sidebar'));
  if (c && k === '`') return act(() => saveSettings({ showTerminal: !settings.showTerminal }));
  if (c && k === ',') return act(openSettings);
  if (c && (k === '=' || k === '+')) return act(() => zoom(0.1));
  if (c && k === '-') return act(() => zoom(-0.1));
  if (c && k === '0') return act(() => saveSettings({ zoom: 1 }));
  if (c && k === 'tab') return act(() => { const ks = [...open.keys()]; if (ks.length > 1) openFile(ks[(ks.indexOf(active) + (s ? -1 : 1) + ks.length) % ks.length]); });
  if (e.altKey && k === 'z') return act(() => saveSettings({ wordWrap: !settings.wordWrap }));
  if (k === 'f5') return act(doRun);
  if (k === 'escape') { $('#settingsModal').hidden = true; hideMenu(); if (!$('#osModal').hidden) return act(() => $('#osClose').click()); if (!$('#droidModal').hidden) return act(() => ($('#droidModal').hidden = true)); }
}, true);
window.addEventListener('beforeunload', () => { saveAll(true); });


// ---------------- cloud builds (GitHub Actions)
let cloudBusy = false, ghLogin = null;
async function refreshGh() {
  const st = await api.gh.status();
  ghLogin = st.connected ? st.login : null;
  $('#sbCloud').innerHTML = ic('cloud');
  $('#sbCloud').appendChild(document.createTextNode(ghLogin ? ' ' + ghLogin : ' Connect GitHub'));
  return st;
}
function openGhModal() {
  return new Promise((resolve) => {
    $('#ghToken').value = ''; $('#ghMsg').textContent = '';
    $('#ghModal').hidden = false; setTimeout(() => $('#ghToken').focus(), 50);
    const close = (ok) => { $('#ghModal').hidden = true; $('#ghSave').onclick = $('#ghClose').onclick = null; resolve(ok); };
    $('#ghClose').onclick = () => close(false);
    $('#ghSave').onclick = async () => {
      $('#ghMsg').textContent = 'Checking…';
      const r = await api.gh.setToken($('#ghToken').value);
      $('#ghToken').value = '';
      if (r.error) { $('#ghMsg').textContent = r.error; return; }
      await refreshGh();
      toast('Connected to GitHub as ' + r.login, 'ok');
      close(true);
    };
  });
}
$('#ghOpen').onclick = () => api.openExternal('https://github.com/settings/tokens/new?scopes=repo,workflow&description=Nova%20Studio');
$('#ghToken').onkeydown = (e) => { if (e.key === 'Enter') $('#ghSave').click(); if (e.key === 'Escape') $('#ghClose').click(); };
$('#sbCloud').onclick = async (e) => {
  if (!ghLogin) return openGhModal();
  menu(e, [
    { label: 'Signed in as ' + ghLogin, icon: 'cloud', run: () => {} },
    { label: 'Disconnect GitHub', icon: 'x', danger: true, run: async () => { await api.gh.logout(); await refreshGh(); toast('GitHub disconnected', 'ok'); } }
  ]);
};
async function cloudBuild(targets) {
  if (cloudBusy) return toast('A cloud build is already running.', 'info');
  let st = await refreshGh();
  if (!st.connected && !(await openGhModal())) return;
  cloudBusy = true; showTerminal();
  const names = { ipa: 'iPhone (.ipa)', apk: 'Android (.apk)', mac: 'Mac app' };
  term('☁ Cloud build: ' + targets.map((t) => names[t]).join(', ') + '\n', 'cmd');
  setStatus('Building in the cloud…', 'busy');
  toast('Cloud build started. It takes 5–15 minutes, you can keep working.', 'info');
  const cfg = await getAppCfg();
  const r = await api.gh.build({ projectDir: project.dir, name: cfg.name, repo: baseName(project.dir), kind: project.kind, targets, app: cfg });
  cloudBusy = false;
  if (r.error) { term('✗ ' + r.error + '\n\n', 'err'); setStatus('Cloud build failed', 'error'); toast('Cloud build failed: ' + r.error, 'err'); return; }
  for (const f of r.files) term('✓ ' + f + '\n', 'ok');
  if (r.files.some((f) => /\.ipa$/i.test(f))) term('Tip: the .ipa is not signed. Install it on your iPhone with a sideloading app (for example Sideloadly or AltStore) using your Apple ID.\n', 'dim');
  if (r.files.some((f) => /\.apk$/i.test(f))) term('Tip: copy the .apk to your Android phone and open it (allow "install unknown apps").\n', 'dim');
  term('\n');
  setStatus(r.partial ? 'Cloud build partly ready' : 'Cloud build ready');
  toast(r.partial ? 'Part of the cloud build is ready.' : 'Cloud build ready!', 'ok', { label: 'Show', run: () => api.fs.reveal(r.files[0] || r.dir) });
}


// ---------------- updates
async function checkForUpdates(manual) {
  const r = await api.checkUpdate();
  if (settings) saveSettings({ lastUpdateCheck: Date.now() });
  if (r.error) { if (manual) toast('Could not check for updates: ' + r.error, 'err'); return; }
  if (r.newer) toast('Nova Studio ' + r.latest + ' is available (you have ' + r.current + ').', 'info', { label: 'Update', run: () => api.updateNow() }, 15000);
  else if (manual) toast('You have the newest Nova Studio (' + r.current + ').', 'ok');
}
// ---------------- app settings (nova.app.json)
function suggestId(name) { const n = (name || 'app').toLowerCase().replace(/[^a-z0-9]/g, '') || 'app'; return 'com.novastudio.' + (/^[a-z]/.test(n) ? n : 'app' + n); }
async function getAppCfg() {
  const def = { name: project ? baseName(project.dir) : 'My App', id: '', version: '1.0.0', icon: '' };
  if (!project) return def;
  const p = join(project.dir, 'nova.app.json');
  if (await api.fs.exists(p)) { try { return { ...def, ...JSON.parse((await api.fs.read(p)).text || '{}') }; } catch {} }
  return def;
}
let appCfgDraft = null;
async function showIcon(rel) {
  const b = $('#appIconBtn'), img = $('#appIconImg');
  if (!rel) { b.classList.remove('has'); img.removeAttribute('src'); return; }
  const port = await api.preview.root(project.dir);
  img.src = 'http://127.0.0.1:' + port + '/' + rel.split('/').map(encodeURIComponent).join('/') + '?t=' + Date.now();
  b.classList.add('has');
}
async function openAppSettings() {
  if (needProject()) return;
  appCfgDraft = await getAppCfg();
  $('#appName').value = appCfgDraft.name;
  $('#appId').value = appCfgDraft.id || suggestId(appCfgDraft.name);
  $('#appVersion').value = appCfgDraft.version;
  $('#appMsg').textContent = '';
  await showIcon(appCfgDraft.icon);
  $('#appModal').hidden = false;
  $('#appName').focus();
}
async function pickIcon() {
  const rel = await api.fs.pickIcon(project.dir);
  if (!rel) return;
  appCfgDraft.icon = rel;
  await showIcon(rel);
  fileCache = null; renderTree();
}
$('#appIconBtn').onclick = pickIcon;
$('#appIconPick').onclick = pickIcon;
$('#appSetBtn').onclick = openAppSettings;
$('#appClose').onclick = $('#appCancel').onclick = () => ($('#appModal').hidden = true);
$('#appName').oninput = () => { if (!$('#appId').dataset.touched) $('#appId').value = suggestId($('#appName').value); };
$('#appId').oninput = () => ($('#appId').dataset.touched = '1');
$('#appSave').onclick = async () => {
  const name = $('#appName').value.trim(), id = $('#appId').value.trim().toLowerCase(), version = $('#appVersion').value.trim() || '1.0.0';
  if (!name || /[\\/:*?"<>|]/.test(name)) return ($('#appMsg').textContent = 'Give the app a name (no \\ / : * ? " < > |).');
  if (!/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(id)) return ($('#appMsg').textContent = 'App ID looks like com.yourname.app (small letters, dots).');
  if (!/^\d+(\.\d+){0,3}$/.test(version)) return ($('#appMsg').textContent = 'Version looks like 1.0.0');
  const cfg = { name, id, version, icon: appCfgDraft.icon || '' };
  await api.fs.write(join(project.dir, 'nova.app.json'), JSON.stringify(cfg, null, 2));
  $('#appModal').hidden = true; delete $('#appId').dataset.touched;
  fileCache = null; renderTree();
  toast('App settings saved', 'ok', null, 2000);
};

// ---------------- publish to GitHub
let pubFiles = [];
async function openPublish() {
  if (needProject()) return;
  const st = await refreshGh();
  if (!st.connected && !(await openGhModal())) return;
  const cfg = await getAppCfg();
  const mem = (settings.publishMemory || {})[project.dir]; // what was used last time for this project
  $('#pubRepo').value = (mem && mem.repo) || cfg.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'my-app';
  $('#pubDesc').value = (mem && mem.description) || cfg.name + ' - made with Nova Studio';
  $('#pubPublic').checked = mem ? !!mem.isPublic : true;
  $('#pubRel').checked = true;
  $('#pubTag').value = 'v' + (cfg.version || '1.0.0');
  $('#pubTitle').value = cfg.name + ' ' + (cfg.version || '1.0.0');
  $('#pubNotes').value = '';
  pubFiles = [];
  $('#pubFiles').textContent = 'No files yet (for example your .exe, .apk or .ipa)';
  $('#pubRelBox').style.display = 'flex';
  $('#pubMsg').textContent = '';
  $('#pubModal').hidden = false;
}
$('#pubRel').onchange = () => ($('#pubRelBox').style.display = $('#pubRel').checked ? 'flex' : 'none');
$('#pubClose').onclick = $('#pubCancel').onclick = () => ($('#pubModal').hidden = true);
$('#pubPick').onclick = async () => {
  const f = await api.fs.pickFiles(join(project.dir, 'build'));
  if (!f.length) return;
  pubFiles = [...new Set([...pubFiles, ...f])];
  $('#pubFiles').textContent = pubFiles.map(baseName).join(', ');
};
$('#pubGo').onclick = async () => {
  const repo = $('#pubRepo').value.trim();
  if (!/^[\w.-]{1,90}$/.test(repo)) return ($('#pubMsg').textContent = 'Use letters, numbers, - and _ in the name.');
  const mem = (settings.publishMemory || {})[project.dir];
  const alreadyPublic = mem && mem.repo === repo && mem.isPublic;
  if ($('#pubPublic').checked && !alreadyPublic && !(await askYes('Make "' + repo + '" public?', 'Anyone on the internet will be able to see the code and download the files.', 'Make public'))) return;
  $('#pubModal').hidden = true;
  showTerminal();
  term('☁ Publishing to GitHub…\n', 'cmd');
  setStatus('Publishing…', 'busy');
  await saveAll(true);
  const r = await api.gh.publish({
    projectDir: project.dir, repo, isPublic: $('#pubPublic').checked, description: $('#pubDesc').value.trim(),
    release: $('#pubRel').checked ? { tag: $('#pubTag').value.trim() || 'v1.0.0', title: $('#pubTitle').value.trim(), notes: $('#pubNotes').value, files: pubFiles } : null
  });
  if (r.error) { term('✗ ' + r.error + '\n\n', 'err'); setStatus('Publish failed', 'error'); return toast('Publish failed: ' + r.error, 'err'); }
  term('✓ Published: ' + (r.release || r.url) + '\n\n', 'ok');
  saveSettings({ publishMemory: { ...(settings.publishMemory || {}), [project.dir]: { repo, description: $('#pubDesc').value.trim(), isPublic: $('#pubPublic').checked } } });
  setStatus('Published');
  toast('Published to GitHub!', 'ok', { label: 'Open', run: () => api.openExternal(r.release || r.url) });
};

// ---------------- preview on phone
let lanOn = false;
async function openPhone() {
  if (needProject()) return;
  if (!previewFile()) return toast('Open a web project or an .html file first.', 'info');
  await api.preview.root(project.dir);
  const r = await api.lan.start();
  if (r.error) return toast(r.error, 'err');
  lanOn = true;
  const file = previewFile();
  const url = r.urls[0] + (file === 'index.html' ? '' : file.split('/').map(encodeURIComponent).join('/'));
  $('#phoneQr').src = r.qr;
  $('#phoneUrl').textContent = url;
  $('#prevPhone').setAttribute('aria-pressed', 'true');
  $('#phoneModal').hidden = false;
}
$('#prevPhone').onclick = openPhone;
$('#phoneClose').onclick = () => ($('#phoneModal').hidden = true);
$('#phoneCopy').onclick = () => { api.copyText($('#phoneUrl').textContent); toast('Address copied', 'ok', null, 1800); };
$('#phoneStop').onclick = async () => { await api.lan.stop(); lanOn = false; $('#prevPhone').setAttribute('aria-pressed', 'false'); $('#phoneModal').hidden = true; toast('Stopped sharing with your phone', 'ok', null, 2000); };

// ---------------- inspect mode
let inspecting = false;
function setInspect(on, quiet) {
  inspecting = on;
  $('#prevInspect').setAttribute('aria-pressed', on);
  const w = $('#prevFrame').contentWindow;
  if (w) w.postMessage({ nova: 'inspect', on }, '*');
  if (on && !quiet) toast('Inspect: click anything in the preview to jump to its code.', 'info', null, 2500);
}
$('#prevInspect').onclick = () => setInspect(!inspecting);
function sendTouch() { const w = $('#prevFrame').contentWindow; if (w) w.postMessage({ nova: 'touch', on: settings.device !== 'desktop' }, '*'); }
$('#prevFrame').addEventListener('load', () => { if (inspecting) setInspect(true, true); sendTouch(); });
window.addEventListener('message', async (e) => {
  const d = e.data;
  if (d && d.nova === 'bg' && /^http:\/\/127\.0\.0\.1:\d+$/.test(e.origin) && /^rgba?\([\d.,\s]+\)$/.test(d.color || '')) {
    const [r, g, b] = d.color.match(/[\d.]+/g).map(Number);
    const bar = $('#statusBar'); bar.style.background = d.color;
    bar.classList.toggle('dark-text', 0.299 * r + 0.587 * g + 0.114 * b > 150);
    return;
  }
  if (!d || d.nova !== 'pick' || !project) return;
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(e.origin)) return;
  setInspect(false);
  const designId = (d.attrs || []).find(([k]) => k === 'data-nova-id');
  if (designId && window.Designer && Designer.current()) {
    await openFile(Designer.current());
    Designer.select(designId[1]);
    return;
  }
  const file = previewFile();
  if (!file) return;
  const p = fromRel(file);
  await openFile(p);
  const model = open.get(p) && open.get(p).model;
  if (!model) return;
  const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const tries = [];
  if (d.id) tries.push('id=["\']' + esc(d.id) + '["\']');
  if (d.text) tries.push('<' + d.tag + '\\b[^>]*>\\s*' + esc(d.text.slice(0, 30)));
  if (d.cls && d.cls.length) tries.push('<' + d.tag + '\\b[^>]*class=["\'][^"\']*\\b' + esc(d.cls[0]) + '\\b');
  if (d.text) tries.push(esc(d.text.slice(0, 30)));
  tries.push('<' + d.tag + '\\b');
  for (const t of tries) {
    const m = model.findMatches(t, false, true, false, null, false, 1);
    if (m.length) {
      editor.setSelection(m[0].range); editor.revealRangeInCenter(m[0].range); editor.focus();
      setStatus('Found <' + d.tag + '> on line ' + m[0].range.startLineNumber);
      return;
    }
  }
  toast('Could not find that element in ' + file + '. It may be made by JavaScript.', 'info');
});

// ---------------- code helpers
function setupCodeHelpers() {
  try {
    if (window.emmetMonaco) { emmetMonaco.emmetHTML(monaco, ['html']); emmetMonaco.emmetCSS(monaco, ['css', 'scss']); }
  } catch (err) { console.warn('emmet', err); }
  const S = monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet, K = monaco.languages.CompletionItemKind.Snippet;
  const snips = {
    javascript: [
      ['log', 'console.log($1);', 'Print to the console'],
      ['fn', 'function ${1:name}(${2}) {\n\t$0\n}', 'Function'],
      ['afn', 'const ${1:name} = (${2}) => {\n\t$0\n};', 'Arrow function'],
      ['for', 'for (let ${1:i} = 0; $1 < ${2:10}; $1++) {\n\t$0\n}', 'For loop'],
      ['forof', 'for (const ${1:item} of ${2:list}) {\n\t$0\n}', 'For…of loop'],
      ['if', 'if (${1:condition}) {\n\t$0\n}', 'If'],
      ['click', "document.querySelector('${1:#button}').addEventListener('click', () => {\n\t$0\n});", 'On click'],
      ['qs', "document.querySelector('${1:selector}')", 'Find element'],
      ['timeout', 'setTimeout(() => {\n\t$0\n}, ${1:1000});', 'Run later'],
      ['fetch', "const res = await fetch('${1:url}');\nconst data = await res.json();", 'Download JSON'],
      ['save', "localStorage.setItem('${1:key}', JSON.stringify(${2:value}));", 'Save in browser'],
      ['load', "JSON.parse(localStorage.getItem('${1:key}') || '${2:null}')", 'Load from browser']
    ],
    css: [
      ['center', 'display: flex;\nalign-items: center;\njustify-content: center;', 'Center children'],
      ['grid', 'display: grid;\ngrid-template-columns: repeat(${1:3}, 1fr);\ngap: ${2:16px};', 'Grid'],
      ['glass', 'background: rgba(255, 255, 255, 0.08);\nbackdrop-filter: blur(20px);\nborder: 1px solid rgba(255, 255, 255, 0.15);\nborder-radius: ${1:20px};', 'Glass card'],
      ['shadow', 'box-shadow: 0 10px 30px rgba(0, 0, 0, ${1:0.25});', 'Soft shadow'],
      ['mobile', '@media (max-width: ${1:600px}) {\n\t$0\n}', 'Phone screens']
    ]
  };
  for (const [lang, list] of Object.entries(snips)) {
    monaco.languages.registerCompletionItemProvider(lang, {
      provideCompletionItems(model, pos) {
        const w = model.getWordUntilPosition(pos);
        const range = { startLineNumber: pos.lineNumber, endLineNumber: pos.lineNumber, startColumn: w.startColumn, endColumn: w.endColumn };
        return { suggestions: list.map(([label, body, doc]) => ({ label, kind: K, insertText: body, insertTextRules: S, documentation: doc, detail: 'Nova snippet', range })) };
      }
    });
  }
}

function editorOptions() {
  return {
      automaticLayout: true, fontSize: settings.fontSize,
      fontFamily: '"Cascadia Code", "JetBrains Mono", Consolas, monospace', fontLigatures: true,
      minimap: { enabled: settings.minimap }, wordWrap: settings.wordWrap ? 'on' : 'off',
      smoothScrolling: true, cursorSmoothCaretAnimation: 'on', cursorBlinking: 'smooth', roundedSelection: true,
      bracketPairColorization: { enabled: true }, guides: { bracketPairs: true }, linkedEditing: true,
      padding: { top: 14 }, renderLineHighlight: 'all', overviewRulerBorder: false, hideCursorInOverviewRuler: true, scrollBeyondLastLine: false, stickyScroll: { enabled: true },
      theme: settings.theme === 'Light' ? 'nova-light' : 'nova-dark'
  };
}
// ---------------- start
(async () => {
  settings = await api.settings.get();
  target = { darwin: 'mac', linux: 'linux' }[settings.platform] || 'exe'; // start on the computer's own system
  hydrateIcons();
  applySettings();
  renderTargets(); renderDevices(); renderCreate(); renderRecent(); renderTabs(); updateWelcome();
  $('#sbVersion').textContent = 'Nova Studio ' + settings.version;
  term('Welcome to Nova Studio ' + settings.version + '  ·  Ctrl+P open file  ·  Ctrl+Shift+P commands\n', 'ok');
  require.config({ paths: { vs: 'node_modules/monaco-editor/min/vs' } });
  require(['vs/editor/editor.main'], async () => {
    const base = { 'editor.background': '#00000000', 'minimap.background': '#00000000', 'focusBorder': '#00000000', 'editorGutter.background': '#00000000',
      'editor.lineHighlightBackground': '#ffffff0a', 'editor.lineHighlightBorder': '#00000000', 'scrollbarSlider.background': '#ffffff14',
      'editorOverviewRuler.background': '#00000000', 'editorOverviewRuler.border': '#00000000', 'scrollbar.shadow': '#00000000', 'minimapSlider.background': '#ffffff10' };
    monaco.editor.defineTheme('nova-dark', { base: 'vs-dark', inherit: true, rules: [{ token: 'comment', foreground: '8b91a8', fontStyle: 'italic' }], colors: base });
    monaco.editor.defineTheme('nova-light', { base: 'vs', inherit: true, rules: [], colors: { ...base, 'editor.lineHighlightBackground': '#0000000a', 'scrollbarSlider.background': '#00000018', 'minimapSlider.background': '#00000010' } });
    editor = monaco.editor.create($('#editor'), { ...editorOptions(), model: null });
    editor.onDidFocusEditorText(() => { focusSide = false; $('#side').classList.remove('focus'); updateStatusBar(); });
    $('#editorWrap').style.setProperty('--split', settings.splitRatio || 0.5);
    editor.onDidChangeCursorPosition(updateStatusBar);
    setupCodeHelpers();
    renderTabs();
    const sess = settings.session;
    if (sess && sess.dir && await api.fs.exists(sess.dir)) await openProject(sess.dir, sess);
    else renderTree();
  });
  checkTools();
  if (settings.updateCheck !== false && Date.now() - (settings.lastUpdateCheck || 0) > 20 * 3600 * 1000) setTimeout(() => checkForUpdates(false), 4000);
  refreshGh();
})();

// Escape closes the top open window (uses its own Close/Cancel button so it tidies up the same way)
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || e.defaultPrevented) return;
  const open = [...document.querySelectorAll('.modal')].filter((m) => !m.hidden && m.id !== 'askModal' && m.id !== 'nameModal');
  const m = open.pop(); if (!m) return;
  const btn = m.querySelector('button[id$="Close"], button[id$="Cancel"]');
  e.preventDefault();
  if (btn) btn.click(); else m.hidden = true;
});
