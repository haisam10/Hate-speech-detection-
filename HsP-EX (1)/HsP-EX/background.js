/*
 * HsP-EX background service worker — proxy to the local model server
 * (http://127.0.0.1:8000) so content scripts never hit CORS/mixed-content.
 */

async function postClassify(apiUrl, text) {
  const base = String(apiUrl || '').replace(/\/+$/, '');
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 10000);
  try {
    const r = await fetch(base + '/classify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
      signal: ctl.signal
    });
    clearTimeout(timer);
    if (!r.ok) return { ok: false, error: 'HTTP ' + r.status };
    const j = await r.json();
    if (typeof j.score !== 'number') return { ok: false, error: 'bad response' };
    return { ok: true, score: j.score, label: j.label, model: j.model || '' };
  } catch (e) {
    clearTimeout(timer);
    return { ok: false, error: String(e && e.message || e) };
  }
}

async function getHealth(apiUrl) {
  const base = String(apiUrl || '').replace(/\/+$/, '');
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 4000);
  try {
    const r = await fetch(base + '/health', { signal: ctl.signal });
    clearTimeout(timer);
    if (!r.ok) return { ok: false, error: 'HTTP ' + r.status };
    const j = await r.json();
    return { ok: true, model: j.model || '', threshold: j.threshold, loaded: !!j.loaded };
  } catch (e) {
    clearTimeout(timer);
    return { ok: false, error: String(e && e.message || e) };
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === 'hspx-api-classify') {
    postClassify(msg.apiUrl, msg.text).then(sendResponse);
    return true; // async response
  }
  if (msg && msg.type === 'hspx-api-health') {
    getHealth(msg.apiUrl).then(sendResponse);
    return true;
  }
  return false;
});
