// ================= Nova Studio - Code tutor =================
// A patient teacher next to the editor: explains code, finds bugs, explains errors and gives
// small lessons with exercises that it checks. Uses the user's own Google Gemini API key.
(function () {
  const T = {
    en: {
      title: 'Tutor', newChat: 'New chat', lang: 'Answers in', connectTitle: 'Your code tutor',
      connectText: 'The tutor explains code, finds mistakes and teaches you step by step. It uses Google Gemini, which is free with your own key.',
      step1: 'Press <b>Get a key</b> and sign in with Google.', step2: 'Press <b>Create API key</b> and copy it.', step3: 'Paste it below and press <b>Connect</b>.',
      getKey: 'Get a key', connect: 'Connect', checking: 'Checking…', keyNote: 'The key is kept encrypted on this computer only.',
      explain: 'Explain', bugs: 'Find bugs', error: 'Explain error', lessons: 'Lessons', placeholder: 'Ask anything about code… (Enter to send)',
      hello: "Hi! I'm your code tutor. Ask me anything, select some code and press <b>Explain</b>, or start a <b>Lesson</b>.",
      noFile: 'Open a file first.', noError: 'The terminal has no output yet. Run your app first.', thinking: 'Thinking…',
      insert: 'Insert', copy: 'Copy', copied: 'Copied', inserted: 'Inserted into the editor',
      check: 'Check my work', next: 'Next lesson', passed: 'Lesson done! 🎉', done: 'done', back: 'Back to chat',
      tracks: 'Pick a lesson. The tutor explains it and gives you a small exercise to do in the editor.',
      disconnect: 'Disconnect Gemini', disconnected: 'Gemini key removed', menuExplain: 'Explain with Tutor', menuBugs: 'Find bugs with Tutor',
      lessonOf: (n, m) => `Lesson ${n} of ${m}`
    },
    lt: {
      title: 'Mokytojas', newChat: 'Naujas pokalbis', lang: 'Atsako', connectTitle: 'Tavo programavimo mokytojas',
      connectText: 'Mokytojas paaiškina kodą, randa klaidas ir moko žingsnis po žingsnio. Jis naudoja Google Gemini – nemokamai su tavo raktu.',
      step1: 'Paspausk <b>Gauti raktą</b> ir prisijunk su Google.', step2: 'Paspausk <b>Create API key</b> ir nukopijuok.', step3: 'Įklijuok žemiau ir paspausk <b>Prijungti</b>.',
      getKey: 'Gauti raktą', connect: 'Prijungti', checking: 'Tikrinu…', keyNote: 'Raktas saugomas užšifruotas tik šiame kompiuteryje.',
      explain: 'Paaiškink', bugs: 'Rask klaidas', error: 'Paaiškink klaidą', lessons: 'Pamokos', placeholder: 'Klausk bet ko apie kodą… (Enter – siųsti)',
      hello: 'Labas! Aš tavo programavimo mokytojas. Klausk ko nori, pažymėk kodą ir spausk <b>Paaiškink</b>, arba pradėk <b>Pamoką</b>.',
      noFile: 'Pirmiausia atsidaryk failą.', noError: 'Terminale dar nieko nėra. Pirmiausia paleisk programą.', thinking: 'Galvoju…',
      insert: 'Įterpti', copy: 'Kopijuoti', copied: 'Nukopijuota', inserted: 'Įterpta į redaktorių',
      check: 'Patikrink mano darbą', next: 'Kita pamoka', passed: 'Pamoka baigta! 🎉', done: 'atlikta', back: 'Atgal į pokalbį',
      tracks: 'Pasirink pamoką. Mokytojas paaiškins ir duos mažą užduotį, kurią darysi redaktoriuje.',
      disconnect: 'Atjungti Gemini', disconnected: 'Gemini raktas pašalintas', menuExplain: 'Paaiškinti su Mokytoju', menuBugs: 'Rasti klaidas su Mokytoju',
      lessonOf: (n, m) => `${n} pamoka iš ${m}`
    }
  };
  const TRACKS = [
    { id: 'web', name: 'HTML & CSS', file: 'lesson.html', lt: ['Pirmas tinklalapis: žymės, antraštės ir pastraipos', 'Nuorodos ir paveikslėliai', 'Sąrašai ir lentelės', 'CSS: spalvos, šriftai ir dydžiai', 'Dėžutės modelis: margin, padding ir border', 'Flexbox: viskas vienoje eilėje', 'Paprastas kortelių išdėstymas', 'Kad tiktų telefonui (responsive)'], lessons: ['Your first web page: tags, headings and paragraphs', 'Links and images', 'Lists and tables', 'CSS: colours, fonts and sizes', 'The box model: margin, padding and border', 'Flexbox: putting things in a row', 'A simple card layout', 'Make it work on a phone (responsive)'] },
    { id: 'js', name: 'JavaScript', file: 'lesson.js', lt: ['Kintamieji ir console.log', 'Skaičiai, tekstas ir matematika', 'if / else sprendimai', 'Ciklai: for ir while', 'Funkcijos', 'Masyvai', 'Objektai', 'Mygtuko paspaudimas: įvykiai ir DOM', 'Mažas darbų sąrašas'], lessons: ['Variables and console.log', 'Numbers, strings and maths', 'if / else decisions', 'Loops: for and while', 'Functions', 'Arrays', 'Objects', 'Clicking a button: events and the DOM', 'A tiny to-do list'] },
    { id: 'py', name: 'Python', file: 'lesson.py', lt: ['print ir kintamieji', 'input ir skaičiai', 'if / elif / else', 'for ir while ciklai', 'Sąrašai', 'Funkcijos', 'Žodynai', 'Mažas spėjimo žaidimas'], lessons: ['print and variables', 'input and numbers', 'if / elif / else', 'for and while loops', 'Lists', 'Functions', 'Dictionaries', 'A small guessing game'] },
    { id: 'dart', name: 'Dart & Flutter', file: 'lib/main.dart', lt: ['Dart pagrindai: kintamieji ir funkcijos', 'Klasės', 'Pirmas Flutter valdiklis', 'Eilutės, stulpeliai ir tarpai', 'Mygtukai ir setState', 'Elementų sąrašai'], lessons: ['Dart basics: variables and functions', 'Classes', 'Your first Flutter widget', 'Rows, columns and padding', 'Buttons and setState', 'Lists of items'] }
  ];

  const st = () => (settings.tutor = settings.tutor || { lang: 'lt', done: [], chat: [] });
  const t = (k) => T[st().lang === 'en' ? 'en' : 'lt'][k];
  const lname = (tr, i) => (st().lang === 'en' ? tr.lessons[i] : (tr.lt && tr.lt[i]) || tr.lessons[i]);
  let hasKey = false, busy = false, lesson = null; // lesson = { track, i }
  const root = document.getElementById('view-tutor');

  // ---------- context from the editor ----------
  function curModel() { const o = active && open.get(active); return o ? o.model : null; }
  function selectionText() {
    if (!editor) return '';
    const m = editor.getModel(), s = editor.getSelection();
    return m && s && !s.isEmpty() ? m.getValueInRange(s) : '';
  }
  function fileContext(maxLen = 14000) {
    const m = curModel(); if (!m) return '';
    let txt = m.getValue(); if (txt.length > maxLen) txt = txt.slice(0, maxLen) + '\n… (file is longer, cut here)';
    return `File: ${relPath(active)} (${langFor(active)})\n\`\`\`${langFor(active)}\n${txt}\n\`\`\``;
  }
  function terminalText() { const o = document.getElementById('termOut'); return o ? o.textContent.slice(-4000).trim() : ''; }

  function system() {
    const lang = st().lang === 'en' ? 'English' : 'Lithuanian';
    return `You are the friendly code tutor built into Nova Studio, an app-making IDE. The person is learning to program.
Teach, don't just do the work: explain simply and step by step, with short sentences and small examples. Use everyday words and explain any technical word the first time you use it.
Keep answers short (usually under 200 words) unless they ask for more. Use Markdown: short paragraphs, lists and fenced code blocks with the language name.
When you fix code, show only the part that changes and say why. When you find bugs, list them by line with a one-line reason each.
If something is unclear, ask one short question. Be encouraging but honest.
Always answer in ${lang}; keep code, keywords and error messages in their original language.`;
  }

  // ---------- markdown ----------
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function inline(s) {
    return esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>');
  }
  function md(src) {
    const out = []; const lines = src.replace(/\r/g, '').split('\n'); let i = 0, list = null;
    const closeList = () => { if (list) { out.push(`</${list}>`); list = null; } };
    while (i < lines.length) {
      const l = lines[i];
      const fence = l.match(/^\s*```\s*([\w+#.-]*)/);
      if (fence) {
        closeList(); const code = []; i++;
        while (i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i++]);
        i++; out.push(`<div class="tu-code"><div class="tu-code-head"><span>${esc(fence[1] || 'code')}</span><button data-act="copy">${esc(t('copy'))}</button><button data-act="insert">${esc(t('insert'))}</button></div><pre>${esc(code.join('\n'))}</pre></div>`);
        continue;
      }
      let m;
      if ((m = l.match(/^(#{1,4})\s+(.*)/))) { closeList(); out.push(`<div class="tu-h">${inline(m[2])}</div>`); }
      else if ((m = l.match(/^\s*[-*•]\s+(.*)/))) { if (list !== 'ul') { closeList(); out.push('<ul>'); list = 'ul'; } out.push(`<li>${inline(m[1])}</li>`); }
      else if ((m = l.match(/^\s*\d+[.)]\s+(.*)/))) { if (list !== 'ol') { closeList(); out.push('<ol>'); list = 'ol'; } out.push(`<li>${inline(m[1])}</li>`); }
      else if (!l.trim()) closeList();
      else { closeList(); out.push(`<p>${inline(l)}</p>`); }
      i++;
    }
    closeList();
    return out.join('');
  }

  // ---------- UI ----------
  function render() {
    if (!root) return;
    root.innerHTML = '';
    const head = el('div', 'side-head', `<span>${esc(t('title'))}</span>`);
    const acts = el('div', 'side-actions');
    const langB = el('button', 'tu-lang', st().lang === 'en' ? 'EN' : 'LT'); langB.title = t('lang');
    langB.onclick = () => { st().lang = st().lang === 'en' ? 'lt' : 'en'; saveSettings({ tutor: st() }); render(); };
    const newB = el('button', 'icon sm', ic('plus')); newB.title = t('newChat'); newB.setAttribute('aria-label', t('newChat'));
    newB.onclick = () => { st().chat = []; lesson = null; saveSettings({ tutor: st() }); render(); };
    acts.append(langB, newB); head.appendChild(acts); root.appendChild(head);
    if (!hasKey) return renderConnect();
    if (root.dataset.mode === 'lessons') return renderLessons();
    renderChat();
  }
  function ic(n) { return window.ICONS && ICONS[n] ? ICONS[n] : ''; }

  function renderConnect() {
    const c = el('div', 'tu-connect');
    c.innerHTML = `<div class="tu-cap">${TUTOR_ICON}</div><div class="tu-ctitle">${esc(t('connectTitle'))}</div><p class="muted small">${esc(t('connectText'))}</p>
      <ol class="small"><li>${t('step1')}</li><li>${t('step2')}</li><li>${t('step3')}</li></ol>`;
    const get = el('button', 'btn', ic('external') + esc(t('getKey'))); get.onclick = () => api.openExternal('https://aistudio.google.com/app/apikey');
    const inp = el('input'); inp.type = 'password'; inp.placeholder = 'AIza…'; inp.spellcheck = false; inp.autocomplete = 'off'; inp.className = 'tu-key';
    const go = el('button', 'btn primary', esc(t('connect')));
    const msg = el('div', 'muted small');
    go.onclick = async () => {
      go.disabled = true; msg.textContent = t('checking');
      const r = await api.tutor.setKey(inp.value);
      go.disabled = false;
      if (r.error) { msg.textContent = r.error; return; }
      hasKey = true; inp.value = ''; render();
    };
    inp.onkeydown = (e) => { if (e.key === 'Enter') go.click(); };
    const note = el('div', 'muted small', esc(t('keyNote')));
    c.append(get, inp, go, msg, note); root.appendChild(c);
  }

  function renderChat() {
    const chips = el('div', 'tu-chips');
    [['explain', explainSel], ['bugs', findBugs], ['error', explainError], ['lessons', () => { root.dataset.mode = 'lessons'; render(); }]].forEach(([k, fn]) => {
      const b = el('button', 'tu-chip', esc(t(k))); b.onclick = fn; chips.appendChild(b);
    });
    root.appendChild(chips);
    const box = el('div', 'tu-msgs'); box.id = 'tuMsgs';
    const chat = st().chat;
    if (!chat.length) box.appendChild(el('div', 'tu-msg model', `<p>${t('hello')}</p>`));
    chat.forEach((m) => box.appendChild(msgEl(m)));
    if (busy) box.appendChild(el('div', 'tu-msg model tu-busy', `<span class="tu-dots"><i></i><i></i><i></i></span> ${esc(t('thinking'))}`));
    root.appendChild(box);
    if (lesson) {
      const tr = TRACKS.find((x) => x.id === lesson.track);
      const bar = el('div', 'tu-lessonbar');
      bar.innerHTML = `<span class="muted small">${esc(tr.name)} · ${esc(t('lessonOf')(lesson.i + 1, tr.lessons.length))}</span>`;
      const ck = el('button', 'btn primary', ic('check') + esc(t('check'))); ck.disabled = busy; ck.onclick = checkWork;
      bar.appendChild(ck); root.appendChild(bar);
    }
    const form = el('div', 'tu-input');
    const ta = el('textarea'); ta.rows = 2; ta.placeholder = t('placeholder'); ta.id = 'tuIn';
    ta.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } };
    const sb = el('button', 'btn primary tu-send', '➤'); sb.title = 'Send'; sb.onclick = send; sb.disabled = busy;
    form.append(ta, sb); root.appendChild(form);
    requestAnimationFrame(() => { box.scrollTop = box.scrollHeight; });
  }
  function msgEl(m) {
    const d = el('div', 'tu-msg ' + (m.role === 'model' ? 'model' : 'user'));
    if (m.role === 'model') d.innerHTML = md(m.text);
    else d.innerHTML = `<p>${inline(m.show || m.text)}</p>`;
    if (m.pass) d.insertAdjacentHTML('afterbegin', `<div class="tu-pass">${esc(t('passed'))}</div>`);
    d.querySelectorAll('.tu-code button').forEach((b) => (b.onclick = () => {
      const code = b.closest('.tu-code').querySelector('pre').textContent;
      if (b.dataset.act === 'copy') { api.copyText(code); toast(t('copied'), 'ok', null, 1500); }
      else insertCode(code);
    }));
    if (m.pass && lesson) {
      const tr = TRACKS.find((x) => x.id === lesson.track);
      if (lesson.i + 1 < tr.lessons.length) { const nb = el('button', 'btn primary', esc(t('next'))); nb.style.marginTop = '8px'; nb.onclick = () => startLesson(lesson.track, lesson.i + 1); d.appendChild(nb); }
    }
    return d;
  }
  function insertCode(code) {
    if (!editor || !curModel()) { toast(t('noFile'), 'warn'); return; }
    const sel = editor.getSelection(), m = editor.getModel();
    let range = sel, text = code;
    // with nothing selected, put the code on its own line below the cursor instead of in the middle of a line
    if (sel.isEmpty() && m.getLineContent(sel.startLineNumber).trim()) {
      const ln = sel.startLineNumber, col = m.getLineMaxColumn(ln);
      range = new monaco.Range(ln, col, ln, col); text = '\n' + code;
    }
    editor.executeEdits('tutor', [{ range, text, forceMoveMarkers: true }]);
    editor.focus(); toast(t('inserted'), 'ok', null, 1500);
  }

  function renderLessons() {
    const back = el('button', 'tu-back', '‹ ' + esc(t('back'))); back.onclick = () => { root.dataset.mode = ''; render(); };
    root.appendChild(back);
    root.appendChild(el('p', 'muted small tu-pad', esc(t('tracks'))));
    const list = el('div', 'tu-tracks');
    TRACKS.forEach((tr) => {
      const doneN = tr.lessons.filter((_, i) => st().done.includes(tr.id + ':' + i)).length;
      const det = el('details', 'tu-track'); if (lesson && lesson.track === tr.id) det.open = true;
      det.innerHTML = `<summary><b>${esc(tr.name)}</b><span class="muted small">${doneN}/${tr.lessons.length}</span></summary>`;
      tr.lessons.forEach((name, i) => {
        const ok = st().done.includes(tr.id + ':' + i);
        const b = el('button', 'tu-lesson' + (ok ? ' ok' : ''), `<span>${ok ? '✓' : i + 1}</span>${esc(lname(tr, i))}`);
        b.onclick = () => startLesson(tr.id, i);
        det.appendChild(b);
      });
      list.appendChild(det);
    });
    root.appendChild(list);
  }

  // ---------- talking to Gemini ----------
  async function ask(text, show, extra) {
    if (busy) return;
    if (!hasKey) { render(); return; }
    const chat = st().chat;
    chat.push({ role: 'user', text, show });
    busy = true; root.dataset.mode = ''; render(); showView('tutor');
    // keep the conversation small: last 16 turns
    const history = chat.slice(-16).map((m) => ({ role: m.role, text: m.text }));
    const r = await api.tutor.ask({ system: system(), history });
    busy = false;
    if (r.error === 'nokey') { hasKey = false; chat.pop(); render(); return; }
    let reply = r.error ? '⚠️ ' + r.error : r.text;
    const msg = { role: 'model', text: reply };
    if (extra && extra.lessonCheck && /\[PASS\]/.test(reply)) {
      msg.text = reply.replace(/\[PASS\]\s*/g, '');
      msg.pass = true;
      const id = lesson.track + ':' + lesson.i;
      if (!st().done.includes(id)) st().done.push(id);
    }
    chat.push(msg);
    if (chat.length > 60) chat.splice(0, chat.length - 60);
    saveSettings({ tutor: st() });
    render();
  }
  async function send() {
    const ta = document.getElementById('tuIn'); const q = ta ? ta.value.trim() : '';
    if (!q) return;
    const ctx = curModel() ? `\n\n(For context, the file I have open:)\n${fileContext(8000)}` : '';
    const sel = selectionText();
    await ask(q + (sel ? `\n\nSelected code:\n\`\`\`\n${sel}\n\`\`\`` : '') + ctx, q);
  }
  function explainSel() {
    if (!curModel()) { toast(t('noFile'), 'warn'); return; }
    const sel = selectionText();
    if (sel) ask(`Explain what this code does, line by line where it helps:\n\`\`\`${langFor(active)}\n${sel}\n\`\`\`\nIt is from ${relPath(active)}.`, `${t('explain')}: ${sel.split('\n')[0].slice(0, 60)}…`);
    else ask(`Explain what this file does, in simple words. Start with one sentence about the whole file, then the main parts.\n${fileContext()}`, `${t('explain')}: ${baseName(active)}`);
  }
  function findBugs() {
    if (!curModel()) { toast(t('noFile'), 'warn'); return; }
    const sel = selectionText();
    ask(`Look for bugs and mistakes in this code. For each: the line, what is wrong, and how to fix it. If you find none, say so and give one tip to make it better.\n${sel ? '```\n' + sel + '\n```\nFrom ' + relPath(active) : fileContext()}`, `${t('bugs')}: ${baseName(active)}`);
  }
  function explainError() {
    const out = terminalText();
    if (!out) { toast(t('noError'), 'warn'); return; }
    ask(`My program printed this in the terminal. Explain what went wrong in simple words and how to fix it.\n\`\`\`\n${out}\n\`\`\`${curModel() ? '\n' + fileContext(8000) : ''}`, t('error'));
  }
  function startLesson(trackId, i) {
    const tr = TRACKS.find((x) => x.id === trackId);
    lesson = { track: trackId, i };
    st().chat = []; root.dataset.mode = '';
    ask(`Teach me lesson ${i + 1} of the "${tr.name}" course: "${tr.lessons[i]}".
Explain the idea briefly with one tiny example. Then give me ONE small exercise to do myself in a file called ${tr.file} in my project (say what the result should be). Do not give the solution. End by telling me to press "${t('check')}" when I'm done.`, `${tr.name}: ${lname(tr, i)}`);
  }
  function checkWork() {
    if (!lesson) return;
    const tr = TRACKS.find((x) => x.id === lesson.track);
    if (!curModel()) { toast(t('noFile'), 'warn'); return; }
    ask(`Check my solution to the exercise you gave me for "${tr.lessons[lesson.i]}".
${fileContext()}
If it does what the exercise asked (small style issues are fine), start your answer with exactly [PASS], praise one good thing and give one tip.
If not, do NOT give the full solution: say what works, then give one clear hint for the next step.`, t('check'), { lessonCheck: true });
  }

  // ---------- wiring ----------
  const TUTOR_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11v5c0 1.5 2.7 3 6 3s6-1.5 6-3v-5M22 9v6"/></svg>';
  if (window.ICONS) ICONS.tutor = TUTOR_ICON;
  document.querySelectorAll('[data-icon="tutor"]').forEach((n) => { n.innerHTML = TUTOR_ICON; n.dataset.iconDone = '1'; });

  function addEditorActions() {
    if (!editor || !window.monaco) return setTimeout(addEditorActions, 500);
    editor.addAction({ id: 'tutor.explain', label: t('menuExplain'), contextMenuGroupId: '0_tutor', contextMenuOrder: 1, run: explainSel });
    editor.addAction({ id: 'tutor.bugs', label: t('menuBugs'), contextMenuGroupId: '0_tutor', contextMenuOrder: 2, run: findBugs });
  }
  window.Tutor = {
    commands: () => [
      { label: 'Tutor: open', icon: 'tutor', run: () => showView('tutor') },
      { label: 'Tutor: explain selection or file', icon: 'tutor', run: explainSel },
      { label: 'Tutor: find bugs', icon: 'tutor', run: findBugs },
      { label: 'Tutor: explain the error in the terminal', icon: 'tutor', run: explainError },
      { label: 'Tutor: lessons', icon: 'tutor', run: () => { showView('tutor'); root.dataset.mode = 'lessons'; render(); } },
      { label: 'Tutor: disconnect Gemini key', icon: 'tutor', run: async () => { await api.tutor.clearKey(); hasKey = false; render(); toast(t('disconnected'), 'info'); } }
    ],
    refresh: render,
    _md: md
  };
  (async () => {
    hasKey = await api.tutor.hasKey();
    const wait = () => (settings && settings.theme ? render() : setTimeout(wait, 200));
    wait();
    addEditorActions();
  })();
})();
