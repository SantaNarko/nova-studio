// Injected into the Live Preview only (never into built apps).
// Lets Nova Studio's "Inspect" mode pick an element and jump to its code.
(function () {
  if (window.__novaInspect) return;
  window.__novaInspect = true;
  let on = false;
  const box = document.createElement('div');
  const tag = document.createElement('div');
  box.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483647;border:2px solid #8ea8ff;background:rgba(142,168,255,.15);border-radius:4px;display:none;transition:all .06s';
  tag.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483647;background:#8ea8ff;color:#0d0f1a;font:600 11px system-ui,sans-serif;padding:2px 6px;border-radius:4px;display:none;white-space:nowrap';
  function attach() { if (!box.isConnected && document.body) { document.body.appendChild(box); document.body.appendChild(tag); } }
  function label(el) {
    let s = el.tagName.toLowerCase();
    if (el.id) s += '#' + el.id;
    if (el.classList.length) s += '.' + [...el.classList].slice(0, 2).join('.');
    return s;
  }
  function show(el) {
    attach();
    const r = el.getBoundingClientRect();
    Object.assign(box.style, { display: 'block', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
    tag.textContent = label(el) + '  ' + Math.round(r.width) + '×' + Math.round(r.height);
    Object.assign(tag.style, { display: 'block', left: Math.max(2, r.left) + 'px', top: (r.top > 22 ? r.top - 20 : r.bottom + 2) + 'px' });
  }
  function hide() { box.style.display = 'none'; tag.style.display = 'none'; }
  document.addEventListener('mousemove', (e) => { if (on && e.target !== document.documentElement) show(e.target); }, true);
  document.addEventListener('click', (e) => {
    if (!on) return;
    e.preventDefault(); e.stopPropagation();
    const el = e.target;
    const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join(' ').trim();
    parent.postMessage({ nova: 'pick', tag: el.tagName.toLowerCase(), id: el.id || '', cls: [...el.classList], text: own.slice(0, 80),
      attrs: [...el.attributes].map((a) => [a.name, a.value.slice(0, 80)]).slice(0, 6) }, '*');
  }, true);
  window.addEventListener('message', (e) => {
    if (e.data && e.data.nova === 'inspect') { on = !!e.data.on; document.documentElement.style.cursor = on ? 'crosshair' : ''; if (!on) hide(); }
  });
  parent.postMessage({ nova: 'ready' }, '*');
})();
