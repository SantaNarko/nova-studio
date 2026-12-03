// ================= Nova Studio - Git view =================
(function () {
  let info = { repo: false };
  let diffEditor = null;

  const git = (args) => api.git(args, project.dir);
  function parseStatus(out) {
    return out.split('\n').filter(Boolean).map((l) => {
      const x = l[0], y = l[1];
      let p = l.slice(3);
      if (p.includes(' -> ')) p = p.split(' -> ')[1];
      p = p.replace(/^"|"$/g, '');
      const st = x === '?' ? 'U' : (y !== ' ' ? y : x);
      return { st: st === 'U' ? 'U' : st, path: p };
    });
  }
  async function load() {
    if (!project) return { repo: false, noProject: true };
    const v = await api.git(['--version'], project.dir);
    if (v.code !== 0) return { repo: false, noGit: true };
    const top = await git(['rev-parse', '--show-toplevel']);
    if (top.code !== 0) return { repo: false };
    const [br, st, lg, rm] = await Promise.all([
      git(['branch', '--show-current']),
      git(['status', '--porcelain=v1', '-uall']),
      git(['log', '--pretty=format:%h\x1f%s\x1f%ar\x1f%an', '-n', '40']),
      git(['remote', 'get-url', 'origin'])
    ]);
    return {
      repo: true, branch: br.stdout.trim() || 'main', changes: parseStatus(st.stdout),
      log: lg.code === 0 ? lg.stdout.split('\n').filter(Boolean).map((l) => { const [h, s, w, a] = l.split('\x1f'); return { h, s, w, a }; }) : [],
      remote: rm.code === 0 ? rm.stdout.trim() : ''
    };
  }
  function badge(n) {
    const b = $('#gitBadge');
    b.hidden = !n; b.textContent = n > 99 ? '99+' : n;
    $('#sbGit').innerHTML = info.repo ? ic('git') : '';
    if (info.repo) $('#sbGit').appendChild(document.createTextNode(' ' + info.branch + (n ? ' · ' + n + ' changed' : '')));
  }
  async function ensureIdentity() {
    const n = await git(['config', 'user.name']);
    const m = await git(['config', 'user.email']);
    if (n.stdout.trim() && m.stdout.trim()) return true;
    const name = await askName('Your name for Git', 'Git writes this name on each saved version.', '', 'Vakaris', 'Next');
    if (!name) return false;
    const email = await askName('Your email for Git', 'Use the same email as your GitHub account if you have one.', '', 'you@example.com', 'Save');
    if (!email) return false;
    await git(['config', 'user.name', name]);
    await git(['config', 'user.email', email]);
    return true;
  }
  async function run(args, okMsg) {
    setStatus('Git: ' + args[0] + '…', 'busy');
    const r = await git(args);
    if (r.code !== 0) {
      setStatus('Git: ' + args[0] + ' failed', 'error');
      term('$ git ' + args.join(' ') + '\n' + (r.stderr || r.stdout) + '\n', 'err');
      showTerminal();
      toast('Git ' + args[0] + ' failed. Details are in the terminal.', 'err');
      return false;
    }
    setStatus(okMsg || 'Ready');
    return r;
  }
  async function commit() {
    const box = $('#gitMsg');
    const msg = box.value.trim();
    if (!msg) { box.focus(); toast('Write a few words about what you changed.', 'info'); return; }
    await saveAll(true);
    if (window.Designer) await Designer.flush();
    if (!(await ensureIdentity())) return;
    if (!(await run(['add', '-A']))) return;
    const st = await git(['status', '--porcelain']);
    if (st.code === 0 && !String(st.stdout || '').trim()) { setStatus('Ready'); toast('Nothing changed since the last saved version.', 'info'); return; }
    if (!(await run(['commit', '-m', msg], 'Version saved'))) return;
    box.value = '';
    toast('Version saved: ' + msg, 'ok');
    refresh();
  }
  async function push() {
    if (!info.remote) {
      const url = await askName('Connect to GitHub', 'Make an empty repository on github.com, then paste its address here.', '', 'https://github.com/you/my-app.git', 'Connect');
      if (!url) return;
      if (!/^(https:\/\/|git@)[\w.@:/~-]+$/.test(url)) return toast('That does not look like a repository address.', 'err');
      if (!(await run(['remote', 'add', 'origin', url]))) return;
    }
    toast('Uploading… a GitHub sign-in window may open.', 'info');
    if (await run(['push', '-u', 'origin', 'HEAD'], 'Uploaded')) toast('Uploaded to GitHub', 'ok');
    refresh();
  }
  async function pull() {
    if (await run(['pull', '--ff-only'], 'Downloaded')) { toast('Downloaded the newest version', 'ok'); await reloadOpenFiles(); }
    refresh();
  }
  async function reloadOpenFiles() {
    for (const [p, e] of open) {
      if (e.kind !== 'text' || isDirty(p)) continue;
      const r = await api.fs.read(p);
      if (r.text != null && r.text !== e.model.getValue()) { e.model.setValue(r.text); e.saved = e.model.getAlternativeVersionId(); }
    }
    renderTabs(); renderTree(); refreshPreview();
  }
  async function restore(h, s) {
    if (info.changes.length && !(await askYes('Restore "' + s + '"?', 'You have changes that are not saved in Git. Restoring will replace your files with this version.', 'Restore', true))) return;
    if (!info.changes.length && !(await askYes('Restore "' + s + '"?', 'Your files will be replaced with this version. You can still go back: this makes a new version.', 'Restore'))) return;
    if (!(await ensureIdentity())) return;
    if (!(await run(['checkout', h, '--', '.']))) return;
    await run(['add', '-A']);
    await git(['commit', '-m', 'Restore version ' + h + ': ' + s]);
    toast('Restored "' + s + '"', 'ok');
    await reloadOpenFiles();
    refresh();
  }
  async function showDiff(c) {
    const p = fromRel(c.path);
    let before = '';
    if (c.st !== 'U' && c.st !== 'A') { const r = await git(['show', 'HEAD:' + c.path]); before = r.code === 0 ? r.stdout : ''; }
    let after = '';
    if (c.st !== 'D') { const r = await api.fs.read(p); if (r.binary) return toast('This is not a text file.', 'info'); after = r.text || ''; }
    $('#diffTitle').textContent = c.path;
    $('#diffModal').hidden = false;
    if (!diffEditor) diffEditor = monaco.editor.createDiffEditor($('#diffEditor'), { automaticLayout: true, readOnly: true, renderSideBySide: true, fontSize: settings.fontSize, minimap: { enabled: false } });
    const old = diffEditor.getModel();
    diffEditor.setModel({ original: monaco.editor.createModel(before, langFor(p)), modified: monaco.editor.createModel(after, langFor(p)) });
    if (old) { old.original.dispose(); old.modified.dispose(); }
  }
  $('#diffClose').onclick = () => ($('#diffModal').hidden = true);

  async function refresh() {
    const body = $('#gitBody');
    info = await load();
    badge(info.repo ? info.changes.length : 0);
    if (!$('#view-git').classList.contains('on')) return;
    body.innerHTML = '';
    if (info.noProject) { body.appendChild(el('div', 'git-empty muted', 'Open a project first.')); return; }
    if (info.noGit) {
      const e = el('div', 'git-empty');
      e.innerHTML = '<div>Git is not installed. Git saves versions of your project so you can always go back.</div>';
      const b = el('button', 'btn primary'); b.textContent = 'Get Git'; b.onclick = () => api.openExternal('https://git-scm.com/download/win');
      e.appendChild(b); body.appendChild(e); return;
    }
    if (!info.repo) {
      const e = el('div', 'git-empty');
      e.innerHTML = '<div><b>Save versions of your project.</b></div><div class="muted">With Git you can go back to any earlier version and upload your project to GitHub.</div>';
      const b = el('button', 'btn primary'); b.innerHTML = ic('git'); b.appendChild(document.createTextNode('Start using Git'));
      b.onclick = async () => {
        if (!(await ensureIdentity())) return;
        await saveAll(true);
        await api.fs.write(join(project.dir, '.gitignore'), 'build/\nnode_modules/\n.dart_tool/\n');
        if (!(await run(['init', '-b', 'main']))) return;
        await run(['add', '-A']);
        if (await run(['commit', '-m', 'First version'], 'Git ready')) toast('Git is ready. Your first version is saved.', 'ok');
        refresh();
      };
      e.appendChild(b); body.appendChild(e); return;
    }
    // commit box
    const box = el('div', 'git-box');
    const ta = el('textarea'); ta.id = 'gitMsg'; ta.placeholder = 'What did you change? (e.g. "Added a start screen")';
    ta.onkeydown = (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); commit(); } };
    box.appendChild(ta);
    const row1 = el('div', 'git-row');
    const cb = el('button', 'btn primary', ic('check')); cb.appendChild(document.createTextNode('Save version')); cb.onclick = commit; cb.disabled = !info.changes.length; row1.appendChild(cb);
    box.appendChild(row1);
    const row2 = el('div', 'git-row');
    const pu = el('button', 'btn', ic('up')); pu.appendChild(document.createTextNode(info.remote ? 'Upload' : 'Upload to GitHub')); pu.onclick = push; row2.appendChild(pu);
    if (info.remote) { const pl = el('button', 'btn', ic('chevronDown')); pl.appendChild(document.createTextNode('Download')); pl.onclick = pull; row2.appendChild(pl); }
    box.appendChild(row2);
    const pubB = el('button', 'btn', ic('cloud')); pubB.appendChild(document.createTextNode('Publish to GitHub…')); pubB.onclick = openPublish;
    box.appendChild(pubB);
    body.appendChild(box);
    // changes
    const h1 = el('div', 'git-sec'); h1.innerHTML = '<span>Changes</span>'; h1.appendChild(el('span')).textContent = String(info.changes.length); body.appendChild(h1);
    if (!info.changes.length) body.appendChild(el('div', 'muted small', 'Nothing changed since the last saved version.')).style.padding = '0 6px';
    for (const c of info.changes) {
      const r = el('div', 'git-file', fileIcon(c.path.split('/').pop()) + `<span class="nm"></span><span class="st st-${c.st}">${c.st}</span>`);
      r.querySelector('.nm').textContent = c.path;
      r.title = { M: 'Changed', A: 'Added', U: 'New file', D: 'Deleted', R: 'Renamed' }[c.st] || c.st;
      r.onclick = () => showDiff(c);
      body.appendChild(r);
    }
    // history
    const h2 = el('div', 'git-sec'); h2.innerHTML = '<span>History</span>'; body.appendChild(h2);
    for (const c of info.log) {
      const r = el('div', 'git-commit');
      r.appendChild(el('div', 'msg')).textContent = c.s;
      const meta = el('div', 'meta'); meta.appendChild(el('span')).textContent = c.w;
      const rb = el('button'); rb.textContent = 'Restore'; rb.title = 'Go back to this version'; rb.onclick = () => restore(c.h, c.s);
      meta.appendChild(rb); r.appendChild(meta);
      r.title = c.h + ' · ' + c.a;
      body.appendChild(r);
    }
  }
  $('#gitRefresh').onclick = refresh;
  $('#sbGit').onclick = () => showView('git');
  document.querySelector('.act[data-view="git"]').addEventListener('click', () => setTimeout(refresh, 0));
  window.addEventListener('focus', () => { if (project) refresh(); });
  setInterval(() => { if (project && document.hasFocus()) refresh(); }, 15000);
  window.GitView = { refresh };
})();
