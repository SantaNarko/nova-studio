// Nova Studio - Code tutor (main process side).
// Keeps the user's Gemini API key encrypted on this computer and sends the questions to Google Gemini.
const { safeStorage } = require('electron');
const fs = require('fs');
const path = require('path');

const MODEL = 'gemini-2.5-flash';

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

  async function gemini(key, system, history) {
    const body = {
      contents: history.map((m) => ({ role: m.role === 'model' ? 'model' : 'user', parts: [{ text: String(m.text || '') }] })),
      generationConfig: { temperature: 0.5 }
    };
    if (system) body.systemInstruction = { parts: [{ text: system }] };
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120000)
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const msg = (j.error && j.error.message) || ('HTTP ' + r.status);
      if (r.status === 400 && /API key/i.test(msg)) throw new Error('Google did not accept this API key.');
      if (r.status === 429) throw new Error('Too many questions for the free Gemini plan right now. Wait a minute and try again.');
      throw new Error(msg);
    }
    const c = (j.candidates || [])[0] || {};
    const text = ((c.content || {}).parts || []).map((p) => p.text || '').join('').trim();
    if (!text) throw new Error(c.finishReason === 'SAFETY' ? 'Gemini did not answer this one. Try asking in another way.' : 'Gemini gave an empty answer. Try again.');
    return text;
  }

  ipcMain.handle('tutor:hasKey', () => !!readKey());
  ipcMain.handle('tutor:setKey', async (e, k) => {
    k = String(k || '').trim();
    if (!k) return { error: 'Paste your key first.' };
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
