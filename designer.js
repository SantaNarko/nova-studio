// ================= Nova Studio - Visual Designer =================
// A project with nova.design.json is edited by dragging blocks onto a phone.
// Every change writes nova.design.json and a complete index.html.
(function () {
  const FILE = 'nova.design.json';
  let cur = null;        // { path, design, sel, undo:[], redo:[] }
  let saveTimer = null;
  let port = 0;

  // ---------- helpers
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  const col = (c, fb = '') => (/^(#[0-9a-f]{3,8}|[a-z]{3,20}|rgba?\([\d\s.,%]+\)|hsla?\([\d\s.,%deg]+\))$/i.test(String(c || '').trim()) ? String(c).trim() : fb);
  const num = (n, fb, lo = 0, hi = 2000) => { const v = Number(n); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fb; };
  const align = (a) => (['left', 'center', 'right'].includes(a) ? a : 'left');
  const FONTS = { 'system-ui': 'system-ui, -apple-system, "Segoe UI", sans-serif', serif: 'Georgia, "Times New Roman", serif', mono: '"Cascadia Code", Consolas, monospace', rounded: '"Segoe UI Rounded", "Arial Rounded MT Bold", system-ui, sans-serif', comic: '"Comic Sans MS", "Comic Neue", cursive' };
  const uid = () => 'i' + Math.random().toString(36).slice(2, 8);
  const sid = () => 's' + Math.random().toString(36).slice(2, 8);
  // the screen being edited
  const S = (d) => { d = d || cur.design; if (cur.si >= d.screens.length) cur.si = d.screens.length - 1; return d.screens[Math.max(0, cur.si)]; };
  function migrate(d) {
    if (!Array.isArray(d.screens) || !d.screens.length) d.screens = [{ id: 'home', name: 'Home', items: Array.isArray(d.items) ? d.items : [] }];
    delete d.items;
    for (const sc of d.screens) { if (!Array.isArray(sc.items)) sc.items = []; if (!sc.id) sc.id = sid(); if (!sc.name) sc.name = 'Screen'; }
    return d;
  }
  const safeHref = (h) => (/^(https?:\/\/|mailto:|tel:|#|[\w./-]+$)/i.test(String(h || '').trim()) ? String(h).trim() : '#');
  const imgSrc = (src, forCanvas) => {
    src = String(src || '').trim();
    if (!src) return '';
    if (/^https?:\/\//i.test(src)) return src;
    if (/^[\w./ -]+$/.test(src) && !src.includes('..')) return forCanvas ? 'http://127.0.0.1:' + port + '/' + src.split('/').map(encodeURIComponent).join('/') : src;
    return '';
  };

  const TYPES = {
    heading: { name: 'Heading', glyph: 'H', make: () => ({ text: 'Big title', size: 30, align: 'left', color: '' }) },
    text: { name: 'Text', glyph: 'T', make: () => ({ text: 'Write something here.', size: 16, align: 'left', color: '' }) },
    button: { name: 'Button', glyph: '▭', make: () => ({ text: 'Button', action: 'message', value: 'Hello!', bg: '', color: '#0d0f1a', radius: 16 }) },
    image: { name: 'Image', glyph: '▣', make: () => ({ src: '', height: 180, radius: 18 }) },
    card: { name: 'Card', glyph: '▢', make: () => ({ title: 'Card title', text: 'Some text inside the card.', bg: '', radius: 20 }) },
    counter: { name: 'Counter', glyph: '#', make: () => ({ label: 'Taps', value: 0, bg: '', color: '#0d0f1a' }) },
    input: { name: 'Text field', glyph: 'I', make: () => ({ placeholder: 'Type here…' }) },
    list: { name: 'List', glyph: '≡', make: () => ({ items: 'First thing\nSecond thing\nThird thing' }) },
    link: { name: 'Link', glyph: '↗', make: () => ({ text: 'Open website', href: 'https://example.com' }) },
    divider: { name: 'Line', glyph: '—', make: () => ({}) },
    spacer: { name: 'Space', glyph: '↕', make: () => ({ height: 24 }) },
    toggle: { name: 'Switch', glyph: '◐', make: () => ({ label: 'Dark mode', on: 'no' }) },
    slider: { name: 'Slider', glyph: '⊸', make: () => ({ label: 'Volume', min: 0, max: 100, value: 50 }) },
    checklist: { name: 'To-do list', glyph: '☑', make: () => ({ items: 'Buy milk\nDo homework\nCall a friend' }) },
    tabbar: { name: 'Tab bar', glyph: '▤', make: () => ({ icons: '🏠\n⚙️\n👤' }) }
  };
  const PROPS = {
    heading: [['text', 'Text', 'text'], ['size', 'Size', 'number'], ['align', 'Align', 'align'], ['color', 'Colour', 'color']],
    text: [['text', 'Text', 'textarea'], ['size', 'Size', 'number'], ['align', 'Align', 'align'], ['color', 'Colour', 'color']],
    button: [['text', 'Text', 'text'], ['action', 'When tapped', 'action'], ['target', 'Screen to open', 'screen'], ['value', 'Message or link', 'text'], ['bg', 'Background', 'color'], ['color', 'Text colour', 'color'], ['radius', 'Roundness', 'number']],
    image: [['src', 'Picture (file in project or web address)', 'picture'], ['height', 'Height', 'number'], ['radius', 'Roundness', 'number']],
    card: [['title', 'Title', 'text'], ['text', 'Text', 'textarea'], ['bg', 'Background', 'color'], ['radius', 'Roundness', 'number']],
    counter: [['label', 'Label', 'text'], ['value', 'Start number', 'number'], ['bg', 'Background', 'color'], ['color', 'Text colour', 'color']],
    input: [['placeholder', 'Hint text', 'text']],
    list: [['items', 'Items (one per line)', 'textarea']],
    link: [['text', 'Text', 'text'], ['href', 'Web address', 'text']],
    divider: [],
    spacer: [['height', 'Height', 'number']],
    toggle: [['label', 'Text', 'text'], ['on', 'Starts on', 'yesno']],
    slider: [['label', 'Text', 'text'], ['min', 'Smallest', 'number'], ['max', 'Biggest', 'number'], ['value', 'Start value', 'number']],
    checklist: [['items', 'Tasks (one per line)', 'textarea']],
    tabbar: [['icons', 'Icon per screen (one per line, emoji works)', 'textarea']]
  };
  const PAGE_PROPS = [['title', 'Page title', 'text'], ['bg', 'Background', 'color'], ['color', 'Text colour', 'color'], ['accent', 'Accent colour', 'color'], ['font', 'Font', 'font']];

  // ---------- rendering (shared by the canvas and the exported page)
  function itemHTML(it, d, forCanvas, screenId) {
    const id = ` data-nova-id="${esc(it.id)}"`;
    const accent = col(d.accent, '#8ea8ff');
    switch (it.type) {
      case 'heading': return `<h1${id} style="margin:0;font-size:${num(it.size, 30, 8, 120)}px;line-height:1.15;letter-spacing:-0.02em;text-align:${align(it.align)};${col(it.color) ? 'color:' + col(it.color) : ''}">${esc(it.text)}</h1>`;
      case 'text': return `<p${id} style="margin:0;font-size:${num(it.size, 16, 8, 80)}px;line-height:1.5;text-align:${align(it.align)};${col(it.color) ? 'color:' + col(it.color) : ''}">${esc(it.text).replace(/\n/g, '<br>')}</p>`;
      case 'button': return `<button${id} data-action="${esc(it.action || 'none')}" data-value="${esc(it.value || '')}" data-target="${esc(it.target || '')}" style="width:100%;min-height:52px;border:none;border-radius:${num(it.radius, 16, 0, 60)}px;background:${col(it.bg, accent)};color:${col(it.color, '#0d0f1a')};font:inherit;font-size:17px;font-weight:700;cursor:pointer">${esc(it.text)}</button>`;
      case 'image': {
        const src = imgSrc(it.src, forCanvas);
        const h = num(it.height, 180, 20, 1200), r = num(it.radius, 18, 0, 200);
        return src ? `<img${id} src="${esc(src)}" alt="" style="display:block;width:100%;height:${h}px;object-fit:cover;border-radius:${r}px">`
          : `<div${id} style="height:${h}px;border-radius:${r}px;background:linear-gradient(135deg,${accent}55,#ff9f6b44);display:flex;align-items:center;justify-content:center;opacity:.9;font-weight:600">Picture</div>`;
      }
      case 'card': return `<div${id} style="padding:18px;border-radius:${num(it.radius, 20, 0, 80)}px;background:${col(it.bg, 'rgba(255,255,255,0.07)')};border:1px solid rgba(255,255,255,0.1)"><div style="font-weight:700;font-size:18px">${esc(it.title)}</div><div style="opacity:.75;margin-top:6px;line-height:1.5">${esc(it.text).replace(/\n/g, '<br>')}</div></div>`;
      case 'counter': return `<div${id} style="padding:20px;border-radius:22px;background:${col(it.bg, accent)};color:${col(it.color, '#0d0f1a')}"><div style="font-weight:600">${esc(it.label)}</div><div class="nv-count" data-start="${num(it.value, 0, -1e9, 1e9)}" style="font-size:56px;font-weight:800;line-height:1.1">${num(it.value, 0, -1e9, 1e9)}</div></div>`;
      case 'input': return `<input${id} placeholder="${esc(it.placeholder)}" style="width:100%;box-sizing:border-box;height:50px;padding:0 16px;border-radius:14px;border:1px solid rgba(255,255,255,0.18);background:rgba(255,255,255,0.06);color:inherit;font:inherit;font-size:16px;outline:none">`;
      case 'list': return `<ul${id} style="margin:0;padding:0;list-style:none;border-radius:16px;overflow:hidden;background:rgba(255,255,255,0.06)">${String(it.items || '').split('\n').filter((x) => x.trim()).map((x) => `<li style="padding:14px 16px;border-bottom:1px solid rgba(255,255,255,0.08)">${esc(x)}</li>`).join('')}</ul>`;
      case 'link': return `<a${id} href="${esc(safeHref(it.href))}" style="color:${accent};font-weight:600">${esc(it.text)}</a>`;
      case 'divider': return `<hr${id} style="width:100%;border:none;border-top:1px solid rgba(255,255,255,0.14);margin:4px 0">`;
      case 'toggle': return `<label${id} class="nv-toggle" style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 16px;border-radius:16px;background:rgba(255,255,255,0.06);font-size:16px;cursor:pointer"><span>${esc(it.label)}</span><input type="checkbox" data-save="${esc(it.id)}"${it.on === 'yes' ? ' checked' : ''} style="appearance:none;-webkit-appearance:none;width:50px;height:30px;border-radius:15px;background:rgba(255,255,255,0.2);position:relative;cursor:pointer;margin:0;transition:background .2s"></label>`;
      case 'slider': {
        const mn = num(it.min, 0, -1e6, 1e6), mx = Math.max(mn + 1, num(it.max, 100, -1e6, 1e6)), v = Math.min(mx, Math.max(mn, num(it.value, 50, -1e6, 1e6)));
        return `<div${id} style="padding:14px 16px;border-radius:16px;background:rgba(255,255,255,0.06)"><div style="display:flex;justify-content:space-between;margin-bottom:8px"><span>${esc(it.label)}</span><b class="nv-out">${v}</b></div><input type="range" data-save="${esc(it.id)}" min="${mn}" max="${mx}" value="${v}" style="width:100%;accent-color:${accent}"></div>`;
      }
      case 'checklist': return `<div${id} style="border-radius:16px;overflow:hidden;background:rgba(255,255,255,0.06)">${String(it.items || '').split('\n').filter((x) => x.trim()).map((x, k) => `<label style="display:flex;align-items:center;gap:12px;padding:14px 16px;border-bottom:1px solid rgba(255,255,255,0.08);cursor:pointer"><input type="checkbox" data-save="${esc(it.id)}-${k}" style="width:20px;height:20px;accent-color:${accent};margin:0"><span class="nv-task">${esc(x)}</span></label>`).join('')}</div>`;
      case 'tabbar': {
        const icons = String(it.icons || '').split('\n');
        const tabs = d.screens.map((sc, k) => {
          const on = sc.id === screenId;
          return `<button data-action="tab" data-target="${esc(sc.id)}" style="flex:1;border:none;background:none;color:${on ? accent : 'inherit'};opacity:${on ? 1 : 0.6};font:inherit;font-size:11px;font-weight:600;display:flex;flex-direction:column;align-items:center;gap:2px;padding:6px 0;cursor:pointer"><span style="font-size:22px;line-height:1">${esc((icons[k] || '•').trim() || '•')}</span>${esc(sc.name)}</button>`;
        }).join('');
        return `<nav${id} class="nv-tabbar" style="display:flex;gap:4px;padding:6px 8px;border-radius:22px;background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.1);backdrop-filter:blur(20px);-webkit-backdrop-filter:blur(20px)">${tabs}</nav>`;
      }
      case 'spacer': return `<div${id} style="height:${num(it.height, 24, 0, 600)}px"></div>`;
      default: return '';
    }
  }
  function pageStyle(d) {
    return `background:${col(d.bg, '#10131f')};color:${col(d.color, '#f2f4fb')};font-family:${FONTS[d.font] || FONTS['system-ui']}`;
  }
  function generate(d) {
    return `<!doctype html>
<!-- Made with the Nova Studio Designer. Edit the design (nova.design.json) in Nova Studio: changes made here are replaced. -->
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(d.title || 'My App')}</title>
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; min-height: 100%; }
  body { ${pageStyle(d)}; -webkit-font-smoothing: antialiased; }
  main[hidden] { display: none; }
  main { animation: nvIn .22s ease; }
  @keyframes nvIn { from { opacity: 0; transform: translateX(14px); } }
  main { max-width: 480px; margin: 0 auto; padding: max(48px, env(safe-area-inset-top)) 20px 32px; display: flex; flex-direction: column; gap: 14px; }
  button:active { transform: scale(.97); }
  input::placeholder { color: inherit; opacity: .5; }
  .nv-toggle input::after { content: ""; position: absolute; top: 3px; left: 3px; width: 24px; height: 24px; border-radius: 50%; background: #fff; transition: transform .2s; }
  .nv-toggle input:checked { background: ${col(d.accent, '#8ea8ff')} !important; }
  .nv-toggle input:checked::after { transform: translateX(20px); }
  input:checked + .nv-task { text-decoration: line-through; opacity: .5; }
  .nv-tabbar { position: fixed; left: 12px; right: 12px; bottom: max(12px, env(safe-area-inset-bottom)); max-width: 456px; margin: 0 auto; z-index: 10; }
  main:has(.nv-tabbar) { padding-bottom: 110px; }
</style>
</head>
<body>
${d.screens.map((sc, i) => `<main data-screen="${esc(sc.id)}"${i ? ' hidden' : ''}>\n${sc.items.map((it) => '  ' + itemHTML(it, d, false, sc.id)).join('\n')}\n</main>`).join('\n')}
<script>
  var screens = [].slice.call(document.querySelectorAll('main[data-screen]')), trail = [];
  function show(id) { screens.forEach(function (m) { m.hidden = m.getAttribute('data-screen') !== id; }); window.scrollTo(0, 0); }
  function current() { var m = screens.filter(function (x) { return !x.hidden; })[0]; return m && m.getAttribute('data-screen'); }
  document.querySelectorAll('[data-action]').forEach(function (b) {
    b.addEventListener('click', function () {
      var a = b.getAttribute('data-action'), v = b.getAttribute('data-value'), t = b.getAttribute('data-target');
      if (a === 'screen' && t && document.querySelector('main[data-screen="' + t + '"]')) { trail.push(current()); show(t); return; }
      if (a === 'back') { show(trail.length ? trail.pop() : screens[0].getAttribute('data-screen')); return; }
      if (a === 'tab' && t) { trail = []; show(t); return; }
      if (a === 'counter') document.querySelectorAll('.nv-count').forEach(function (c) { c.textContent = Number(c.textContent) + 1; });
      else if (a === 'message') alert(v || 'Hello!');
      else if (a === 'link' && /^(https?:|mailto:|tel:|#|[\\w./-]+$)/i.test(v)) location.href = v;
    });
  });
  // switches, sliders and to-do ticks are remembered on the device
  function key(k) { return 'nova:' + document.title + ':' + k; }
  document.querySelectorAll('[data-save]').forEach(function (inp) {
    var k = key(inp.getAttribute('data-save')), saved = null;
    try { saved = localStorage.getItem(k); } catch (e) {}
    if (saved !== null) { if (inp.type === 'checkbox') inp.checked = saved === '1'; else inp.value = saved; }
    var out = inp.parentNode.querySelector('.nv-out');
    if (out) out.textContent = inp.value;
    inp.addEventListener('input', function () {
      if (out) out.textContent = inp.value;
      try { localStorage.setItem(k, inp.type === 'checkbox' ? (inp.checked ? '1' : '0') : inp.value); } catch (e) {}
    });
  });
</script>
</body>
</html>
`;
  }

  // ---------- files
  async function readDesign(p) {
    const r = await api.fs.read(p);
    if (!r.text && r.text !== '') return null;
    try { return migrate(JSON.parse(r.text)); } catch { return null; }
  }
  async function writeOut(path, d) {
    const dir = path.replace(/[\\/][^\\/]*$/, '');
    const indexPath = join(dir, 'index.html');
    const html = generate(d);
    await api.fs.write(path, JSON.stringify(d, null, 2));
    await api.fs.write(indexPath, html);
    const ent = open.get(indexPath);
    if (ent && ent.kind === 'text') { ent.model.setValue(html); ent.saved = ent.model.getAlternativeVersionId(); renderTabs(); }
  }
  function schedule() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flush, 350);
  }
  async function flush() {
    clearTimeout(saveTimer); saveTimer = null;
    if (!cur) return;
    await writeOut(cur.path, cur.design);
    if (typeof refreshPreview === 'function') refreshPreview();
  }

  // ---------- state changes
  function change(fn) {
    cur.undo.push(JSON.stringify(cur.design)); if (cur.undo.length > 100) cur.undo.shift();
    cur.redo = [];
    fn(cur.design);
    render(); schedule();
  }
  function undo() { if (!cur.undo.length) return; cur.redo.push(JSON.stringify(cur.design)); cur.design = JSON.parse(cur.undo.pop()); render(); schedule(); }
  function redo() { if (!cur.redo.length) return; cur.undo.push(JSON.stringify(cur.design)); cur.design = JSON.parse(cur.redo.pop()); render(); schedule(); }
  function addItem(type, index) {
    const it = { id: uid(), type, ...TYPES[type].make() };
    change((d) => {
      if (index == null) {
        const si = S(d).items.findIndex((x) => x.id === cur.sel);
        index = si >= 0 ? si + 1 : S(d).items.length;
      }
      S(d).items.splice(index, 0, it);
    });
    select(it.id);
  }
  function moveItem(id, index) {
    change((d) => {
      const from = S(d).items.findIndex((x) => x.id === id);
      if (from < 0) return;
      const [it] = S(d).items.splice(from, 1);
      S(d).items.splice(from < index ? index - 1 : index, 0, it);
    });
  }
  function removeSel() {
    if (!cur.sel) return;
    const i = S().items.findIndex((x) => x.id === cur.sel);
    change((d) => S(d).items.splice(i, 1));
    cur.sel = (S().items[i] || S().items[i - 1] || {}).id || null;
    render();
  }
  function select(id) {
    if (!cur) return;
    if (id) { const k = cur.design.screens.findIndex((sc) => sc.items.some((x) => x.id === id)); if (k >= 0) cur.si = k; }
    cur.sel = id; render();
  }

  // ---------- UI
  function render() {
    const root = $('#designer');
    if (!cur || root.hidden) return;
    const d = cur.design;
    if (!root.firstChild) build();
    // canvas
    const scr = root.querySelector('.dz-screen');
    scr.setAttribute('style', pageStyle(d) + ';--dz-accent:' + col(d.accent, '#8ea8ff'));
    scr.innerHTML = S(d).items.length ? S(d).items.map((it) => `<div class="dz-item${it.id === cur.sel ? ' sel' : ''}" draggable="true" data-id="${esc(it.id)}">${itemHTML(it, d, true, S(d).id)}</div>`).join('')
      : '<div class="dz-empty">Drag blocks here from the left,<br>or click a block to add it.</div>';
    renderScreens();
    root.querySelector('[data-a=undo]').disabled = !cur.undo.length;
    root.querySelector('[data-a=redo]').disabled = !cur.redo.length;
    renderProps();
  }
  function field(label, type, value, onInput) {
    const f = el('label', 'dz-field');
    f.appendChild(el('span')).textContent = label;
    let inp;
    if (type === 'textarea') { inp = el('textarea'); inp.value = value == null ? '' : value; }
    else if (type === 'picture') {
      const row = el('div', 'colrow');
      const txt = el('input'); txt.type = 'text'; txt.value = value || ''; txt.placeholder = 'images/photo.png or https://…';
      txt.oninput = () => onInput(txt.value.trim());
      const pick = el('button', 'btn', ic('image')); pick.title = 'Choose a picture from your computer'; pick.setAttribute('aria-label', 'Choose a picture');
      pick.onclick = async (e) => { e.preventDefault(); const rel = await api.fs.pickImage(project.dir); if (rel) { txt.value = rel; onInput(rel); fileCache = null; renderTree(); } };
      row.appendChild(txt); row.appendChild(pick); f.appendChild(row);
      return f;
    } else if (type === 'align' || type === 'action' || type === 'font' || type === 'screen' || type === 'yesno') {
      inp = el('select');
      const opts = type === 'align' ? [['left', 'Left'], ['center', 'Center'], ['right', 'Right']]
        : type === 'action' ? [['none', 'Nothing'], ['screen', 'Go to a screen'], ['back', 'Go back'], ['counter', 'Add 1 to counters'], ['message', 'Show a message'], ['link', 'Open a link']]
          : type === 'screen' ? [['', '(choose)'], ...cur.design.screens.map((sc) => [sc.id, sc.name])]
          : type === 'yesno' ? [['no', 'No'], ['yes', 'Yes']]
          : [['system-ui', 'Modern'], ['rounded', 'Rounded'], ['serif', 'Classic (serif)'], ['mono', 'Code (mono)'], ['comic', 'Comic']];
      for (const [v, n] of opts) { const o = el('option'); o.value = v; o.textContent = n; inp.appendChild(o); }
      inp.value = value || opts[0][0];
      if (type === 'screen' && value && !opts.some((o) => o[0] === value)) inp.value = '';
    } else if (type === 'color') {
      const row = el('div', 'colrow');
      const pick = el('input'); pick.type = 'color'; pick.value = /^#[0-9a-f]{6}$/i.test(value) ? value : '#8ea8ff';
      const txt = el('input'); txt.type = 'text'; txt.value = value || ''; txt.placeholder = 'Automatic';
      pick.oninput = () => { txt.value = pick.value; onInput(pick.value); };
      const syncPick = () => {
        let v = txt.value.trim();
        if (/^#[0-9a-f]{3}$/i.test(v)) v = '#' + v.slice(1).split('').map((c) => c + c).join('');
        if (/^#[0-9a-f]{6}$/i.test(v)) pick.value = v.toLowerCase();
      };
      txt.oninput = syncPick;
      txt.onchange = () => { syncPick(); onInput(txt.value.trim()); };
      row.appendChild(pick); row.appendChild(txt); f.appendChild(row);
      return f;
    } else { inp = el('input'); inp.type = type === 'number' ? 'number' : 'text'; inp.value = value == null ? '' : value; }
    inp.addEventListener(type === 'number' || type === 'text' || type === 'textarea' ? 'input' : 'change', () => onInput(type === 'number' ? Number(inp.value) : inp.value));
    f.appendChild(inp);
    return f;
  }
  function renderScreens() {
    const box = $('#designer .dz-screens'); if (!box) return;
    box.innerHTML = '';
    cur.design.screens.forEach((sc, i) => {
      const b = el('button', 'dz-tab' + (i === cur.si ? ' on' : ''));
      b.textContent = sc.name;
      b.title = 'Double-click to rename · right-click for more';
      b.onclick = () => { if (cur.si !== i) { cur.si = i; cur.sel = null; render(); } };
      b.ondblclick = () => renameScreen(i);
      b.oncontextmenu = (e) => { e.preventDefault(); menu(e, [
        { label: 'Rename', icon: 'edit', run: () => renameScreen(i) },
        { label: 'Duplicate', icon: 'copy', run: () => { const c = JSON.parse(JSON.stringify(sc)); c.id = sid(); c.name = sc.name + ' copy'; c.items.forEach((x) => (x.id = uid())); change((d) => d.screens.splice(i + 1, 0, c)); cur.si = i + 1; render(); } },
        ...(i > 0 ? [{ label: 'Make first screen', icon: 'up', run: () => { change((d) => { const [x] = d.screens.splice(i, 1); d.screens.unshift(x); }); cur.si = 0; render(); } }] : []),
        ...(cur.design.screens.length > 1 ? ['-', { label: 'Delete screen', icon: 'trash', danger: true, run: async () => { if (!(await askYes('Delete the screen "' + sc.name + '"?', 'Blocks on this screen are deleted too. You can undo with Ctrl+Z.', 'Delete', true))) return; change((d) => d.screens.splice(i, 1)); cur.si = Math.max(0, i - 1); cur.sel = null; render(); } }] : [])
      ]); };
      box.appendChild(b);
    });
    const add = el('button', 'dz-tab add', ic('plus')); add.title = 'Add a screen'; add.setAttribute('aria-label', 'Add a screen');
    add.onclick = () => { const r = add.getBoundingClientRect(); menu({ clientX: r.left, clientY: r.bottom + 6 }, Object.entries(SCREEN_TEMPLATES).map(([k, t]) => ({ label: t.label, icon: t.icon, run: () => addScreen(k) }))); };
    box.appendChild(add);
  }
  const back = () => ({ type: 'button', text: '← Back', action: 'back', value: '', target: '', bg: 'rgba(255,255,255,0.1)', color: '#f2f4fb', radius: 16 });
  const SCREEN_TEMPLATES = {
    blank: { label: 'Blank screen', icon: 'blank', name: 'New screen', items: (n) => [{ type: 'heading', text: n, size: 30, align: 'left', color: '' }, back()] },
    login: { label: 'Login screen', icon: 'appset', name: 'Login', items: () => [
      { type: 'spacer', height: 40 }, { type: 'heading', text: 'Welcome back', size: 32, align: 'center', color: '' },
      { type: 'text', text: 'Sign in to continue', size: 16, align: 'center', color: '#a3a9be' },
      { type: 'input', placeholder: 'Email' }, { type: 'input', placeholder: 'Password' },
      { type: 'button', text: 'Sign in', action: 'message', value: 'Signed in!', target: '', bg: '', color: '#0d0f1a', radius: 16 },
      { type: 'link', text: 'Forgot password?', href: '#' }] },
    profile: { label: 'Profile screen', icon: 'git', name: 'Profile', items: () => [
      { type: 'image', src: '', height: 120, radius: 60 }, { type: 'heading', text: 'Your name', size: 28, align: 'center', color: '' },
      { type: 'text', text: 'A few words about you.', size: 16, align: 'center', color: '#a3a9be' },
      { type: 'card', title: '42', text: 'Things made', bg: '', radius: 20 }, { type: 'button', text: 'Edit profile', action: 'message', value: 'Coming soon', target: '', bg: '', color: '#0d0f1a', radius: 16 }, back()] },
    list: { label: 'List screen', icon: 'files', name: 'List', items: () => [
      { type: 'heading', text: 'My list', size: 30, align: 'left', color: '' }, { type: 'input', placeholder: 'Search…' },
      { type: 'list', items: 'First item\nSecond item\nThird item\nFourth item' }, back()] },
    todo: { label: 'To-do screen', icon: 'check', name: 'To-do', items: () => [
      { type: 'heading', text: 'Today', size: 30, align: 'left', color: '' }, { type: 'checklist', items: 'Wake up\nHomework\nBuild an app in Nova Studio' }, back()] },
    settings: { label: 'Settings screen', icon: 'gear', name: 'Settings', items: () => [
      { type: 'heading', text: 'Settings', size: 30, align: 'left', color: '' }, { type: 'toggle', label: 'Notifications', on: 'yes' },
      { type: 'toggle', label: 'Dark mode', on: 'yes' }, { type: 'slider', label: 'Volume', min: 0, max: 100, value: 70 }, back()] }
  };
  async function addScreen(kind) {
    const t = SCREEN_TEMPLATES[kind];
    const name = await askName('New screen', 'Give the screen a name.', t.name, 'Settings', 'Add');
    if (!name) return;
    const sc = { id: sid(), name: name.slice(0, 40), items: t.items(name.slice(0, 40)).map((x) => ({ id: uid(), ...x })) };
    change((d) => d.screens.push(sc)); cur.si = cur.design.screens.length - 1; cur.sel = null; render();
  }
  async function renameScreen(i) {
    const sc = cur.design.screens[i];
    const name = await askName('Rename screen', '', sc.name, '', 'Rename');
    if (name) { change((d) => (d.screens[i].name = name.slice(0, 40))); }
  }
  // property edits are merged into one undo step per field focus
  let lastEditKey = null;
  function setProp(target, key, v) {
    const k = (target ? target.id : 'page') + ':' + key;
    if (lastEditKey !== k) { cur.undo.push(JSON.stringify(cur.design)); cur.redo = []; lastEditKey = k; }
    if (target) { const it = S().items.find((x) => x.id === target.id); if (it) it[key] = v; }
    else cur.design[key] = v;
    // refresh canvas only (keep the form and its focus)
    const keepProps = true;
    const root = $('#designer');
    const scr = root.querySelector('.dz-screen');
    scr.setAttribute('style', pageStyle(cur.design) + ';--dz-accent:' + col(cur.design.accent, '#8ea8ff'));
    scr.innerHTML = S().items.map((it) => `<div class="dz-item${it.id === cur.sel ? ' sel' : ''}" draggable="true" data-id="${esc(it.id)}">${itemHTML(it, cur.design, true, S().id)}</div>`).join('') || '<div class="dz-empty">Drag blocks here from the left,<br>or click a block to add it.</div>';

    root.querySelector('[data-a=undo]').disabled = !keepProps;
    schedule();
  }
  function renderProps() {
    lastEditKey = null;
    const box = $('#designer .dz-props'); box.innerHTML = '';
    const it = S().items.find((x) => x.id === cur.sel);
    if (!it) {
      box.appendChild(el('h4')).textContent = 'App';
      box.appendChild(el('div', 'muted small')).textContent = 'Click a block on the phone to change it.';
      for (const [k, label, type] of PAGE_PROPS) box.appendChild(field(label, type, cur.design[k], (v) => setProp(null, k, v)));
      return;
    }
    box.appendChild(el('h4')).textContent = TYPES[it.type].name;
    for (const [k, label, type] of PROPS[it.type]) {
      if (it.type === 'button' && k === 'target' && it.action !== 'screen') continue;
      if (it.type === 'button' && k === 'value' && !['message', 'link'].includes(it.action)) continue;
      box.appendChild(field(label, type, it[k], (v) => { setProp(it, k, v); if (k === 'action') renderProps(); }));
    }
    const acts = el('div', 'dz-actions');
    const b = (label, icon, fn, cls) => { const x = el('button', 'btn ' + (cls || ''), ic(icon)); x.appendChild(document.createTextNode(label)); x.onclick = fn; acts.appendChild(x); };
    const i = S().items.indexOf(it);
    b('Up', 'up', () => i > 0 && moveItem(it.id, i - 1));
    b('Copy', 'copy', () => { const c = { ...JSON.parse(JSON.stringify(it)), id: uid() }; change((d) => S(d).items.splice(i + 1, 0, c)); select(c.id); });
    b('Delete', 'trash', removeSel, 'danger');
    box.appendChild(acts);
  }
  function build() {
    const root = $('#designer');
    root.innerHTML = `
      <div class="dz-palette"><div class="sec">Blocks</div></div>
      <div class="dz-center">
        <div class="dz-tools">
          <div class="dz-screens"></div><div class="spacer"></div>
          <button class="icon sm" data-a="undo" title="Undo (Ctrl+Z)" aria-label="Undo">${ic('undo')}</button>
          <button class="icon sm" data-a="redo" title="Redo (Ctrl+Y)" aria-label="Redo">${ic('redo')}</button>
          <button class="btn" data-a="code" title="See the HTML this makes">${ic('files')}<span>View code</span></button>
        </div>
        <div class="dz-stage"><div class="dz-phone"><div class="dz-screen"></div></div></div>
      </div>
      <div class="dz-props"></div>`;
    const pal = root.querySelector('.dz-palette');
    for (const [type, t] of Object.entries(TYPES)) {
      const c = el('div', 'dz-comp'); c.draggable = true; c.tabIndex = 0;
      c.innerHTML = `<span class="gl">${esc(t.glyph)}</span><span>${esc(t.name)}</span>`;
      c.title = 'Drag onto the phone, or click to add';
      c.ondragstart = (e) => { e.dataTransfer.setData('text/plain', 'new:' + type); e.dataTransfer.effectAllowed = 'copy'; };
      c.onclick = () => addItem(type);
      c.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); addItem(type); } };
      pal.appendChild(c);
    }
    root.querySelector('[data-a=undo]').onclick = undo;
    root.querySelector('[data-a=redo]').onclick = redo;
    root.querySelector('[data-a=code]').onclick = async () => { await flush(); openFile(join(cur.path.replace(/[\\/][^\\/]*$/, ''), 'index.html')); };
    const scr = root.querySelector('.dz-screen');
    const stage = root.querySelector('.dz-stage');
    const fit = () => stage.style.setProperty('--dz-zoom', Math.min(1, Math.max(0.45, (stage.clientWidth - 48) / 410)));
    new ResizeObserver(fit).observe(stage); fit();
    stage.addEventListener('click', (e) => {
      const item = e.target.closest('.dz-item');
      select(item ? item.dataset.id : null);
    });
    scr.addEventListener('dragstart', (e) => {
      const item = e.target.closest('.dz-item'); if (!item) return;
      e.dataTransfer.setData('text/plain', 'move:' + item.dataset.id); e.dataTransfer.effectAllowed = 'move';
    });
    const clearMarks = () => { scr.classList.remove('drop-end'); scr.querySelectorAll('.drop-before').forEach((x) => x.classList.remove('drop-before')); };
    const dropIndex = (y) => {
      const items = [...scr.querySelectorAll('.dz-item')];
      for (let i = 0; i < items.length; i++) { const r = items[i].getBoundingClientRect(); if (y < r.top + r.height / 2) return i; }
      return items.length;
    };
    stage.addEventListener('dragover', (e) => {
      e.preventDefault();
      clearMarks();
      const i = dropIndex(e.clientY);
      const items = scr.querySelectorAll('.dz-item');
      if (items[i]) items[i].classList.add('drop-before'); else scr.classList.add('drop-end');
    });
    stage.addEventListener('dragleave', (e) => { if (!stage.contains(e.relatedTarget)) clearMarks(); });
    stage.addEventListener('drop', (e) => {
      e.preventDefault(); clearMarks();
      const data = e.dataTransfer.getData('text/plain') || '';
      const i = dropIndex(e.clientY);
      if (data.startsWith('new:') && TYPES[data.slice(4)]) addItem(data.slice(4), i);
      else if (data.startsWith('move:')) moveItem(data.slice(5), i);
    });
  }
  document.addEventListener('keydown', (e) => {
    if (!cur || $('#designer').hidden) return;
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement && document.activeElement.tagName);
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === 'z' && !typing) { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    else if ((e.ctrlKey || e.metaKey) && k === 'y' && !typing) { e.preventDefault(); redo(); }
    else if ((k === 'delete' || k === 'backspace') && !typing && cur.sel) { e.preventDefault(); removeSel(); }
    else if (k === 'escape' && !typing && cur.sel) select(null);
  });

  // ---------- public
  window.Designer = {
    isDesign: (p) => /(^|[\\/])nova\.design\.json$/i.test(p),
    current: () => (cur ? cur.path : null),
    async load(p) {
      const d = await readDesign(p);
      if (!d) { toast('nova.design.json is damaged and cannot be opened in the Designer.', 'err'); return false; }
      if (!cur || cur.path !== p) cur = { path: p, design: d, sel: null, si: 0, undo: [], redo: [] };
      port = await api.preview.root(project.dir);
      return true;
    },
    async show(p) {
      if (!cur || cur.path !== p) await this.load(p);
      port = await api.preview.root(project.dir);
      $('#designer').innerHTML = '';
      render();
    },
    select,
    flush,
    generate,
    async prepareProject(dir) {
      const dp = join(dir, FILE);
      if (!(await api.fs.exists(dp))) { if (cur && !cur.path.startsWith(dir)) cur = null; return; }
      if (!(await api.fs.exists(join(dir, 'index.html')))) {
        const d = await readDesign(dp);
        if (d) await api.fs.write(join(dir, 'index.html'), generate(d));
      }
    }
  };
})();
