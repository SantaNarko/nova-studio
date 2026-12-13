// Nova Studio - Code tutor (main process side).
// Keeps the user's Gemini API key encrypted on this computer and sends the questions to Google Gemini.
const { safeStorage } = require('electron');
const fs = require('fs');
const path = require('path');

// Google retires older models for new keys, so Nova asks Google which models this key may use
// and picks the best "flash" model from that list (and tries the next one if Google refuses it).
const PREFER = [/^gemini-3\.5-flash$/, /^gemini-3\.5-flash-lite$/, /^gemini-3[\d.]*-flash$/, /^gemini-flash-latest$/, /^gemini-[\d.]+-flash$/, /^gemini-flash-lite-latest$/, /^gemini-[\d.]+-flash-lite$/, /flash/];
const FALLBACK = ['gemini-3.5-flash', 'gemini-3.5-flash-lite', 'gemini-flash-latest', 'gemini-2.5-flash'];

module.exports = function ({ app, ipcMain }) {
  const keyFile = () => path.join(app.getPath('userData'), 'gemini.key');
  function readKey() {
    try {
      const raw = fs.readFileSync(keyFile());
      return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(raw) : raw.toString('utf8');
    } catch { return ''; }
  }
  function writeKey(k) {
    const data = safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(k) : Buffer.from(k, 'utf8');
    fs.writeFileSync(keyFile(), data);
  }

  const modelFile = () => path.join(app.getPath('userData'), 'gemini.model');
  const bad = new Set();
  async function listModels(key) {
    try {
      const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': key }, signal: AbortSignal.timeout(20000) });
      if (!r.ok) return [];
      const j = await r.json();
      return (j.models || []).filter((m) => (m.supportedGenerationMethods || []).includes('generateContent')).map((m) => m.name.replace(/^models\//, ''));
    } catch { return []; }
  }
  async function candidates(key) {
    let saved = ''; try { saved = fs.readFileSync(modelFile(), 'utf8').trim(); } catch {}
    const names = await listModels(key);
    const ranked = [];
    for (const re of PREFER) for (const n of names.filter((x) => re.test(x) && !/preview|exp|tts|image|audio|live|embed/.test(x)).sort().reverse()) if (!ranked.includes(n)) ranked.push(n);
    const list = [saved, ...ranked, ...FALLBACK].filter((n, i, a) => n && a.indexOf(n) === i && !bad.has(n));
    return list.length ? list : FALLBACK;
  }
  async function callModel(key, model, system, history) {
    const body = {
      contents: history.map((m) => ({ role: m.role === 'model' ? 'model' : 'user', parts: [{ text: String(m.text || '') }] })),
      generationConfig: { temperature: 0.5 }
    };
    if (system) body.systemInstruction = { parts: [{ text: system }] };
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120000)
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const msg = (j.error && j.error.message) || ('HTTP ' + r.status);
      const e = new Error(msg);
      // this model is retired or not open to this key: try the next one
      e.retry = r.status === 404 || /no longer available|not found|not supported|update your code to use/i.test(msg);
      if (!e.retry && (r.status === 400 || r.status === 401 || r.status === 403) && /API key|permission|unauthenticated/i.test(msg)) e.message = 'Google did not accept this API key.';
      if (r.status === 429) e.message = 'Too many questions for the free Gemini plan right now. Wait a minute and try again.';
      throw e;
    }
    const c = (j.candidates || [])[0] || {};
    const text = ((c.content || {}).parts || []).map((p) => p.text || '').join('').trim();
    if (!text) throw new Error(c.finishReason === 'SAFETY' ? 'Gemini did not answer this one. Try asking in another way.' : 'Gemini gave an empty answer. Try again.');
    return text;
  }
  async function gemini(key, system, history) {
    let last;
    for (const model of (await candidates(key)).slice(0, 6)) {
      try {
        const text = await callModel(key, model, system, history);
        try { fs.writeFileSync(modelFile(), model); } catch {}
        return text;
      } catch (e) {
        last = e;
        if (!e.retry) throw e;
        bad.add(model);
      }
    }
    throw last || new Error('No Gemini model is available for this key.');
  }

  ipcMain.handle('tutor:hasKey', () => !!readKey());
  ipcMain.handle('tutor:setKey', async (e, k) => {
    k = String(k || '').trim();
    if (!k) return { error: 'Paste your key first.' };
    try { fs.rmSync(modelFile(), { force: true }); } catch {}
    bad.clear();
    try { await gemini(k, '', [{ role: 'user', text: 'Reply with the single word OK.' }]); }
    catch (err) { return { error: err.message }; }
    writeKey(k);
    return { ok: true };
  });
  ipcMain.handle('tutor:clearKey', () => { try { fs.rmSync(keyFile(), { force: true }); } catch {} return { ok: true }; });
  ipcMain.handle('tutor:ask', async (e, o) => {
    const key = readKey();
    if (!key) return { error: 'nokey' };
    try { return { text: await gemini(key, o.system, o.history || []) }; }
    catch (err) { return { error: err.name === 'TimeoutError' ? 'Gemini took too long. Try again.' : err.message }; }
  });
};
