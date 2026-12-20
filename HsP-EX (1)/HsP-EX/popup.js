/* HsP-EX popup controller v1.1 */
const $ = (id) => document.getElementById(id);

let tabId = null;
let timer = null;
const DEFAULT_API = 'http://127.0.0.1:8000';

async function getTab() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  return tabs[0] || null;
}

function sendToPage(msg) {
  return new Promise((resolve) => {
    if (tabId == null) { resolve(null); return; }
    chrome.tabs.sendMessage(tabId, msg, (resp) => {
      if (chrome.runtime.lastError) resolve(null);
      else resolve(resp);
    });
  });
}

function sendToBackground(msg) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(msg, (resp) => {
      if (chrome.runtime.lastError) resolve(null);
      else resolve(resp);
    });
  });
}

async function refreshStats() {
  const resp = await sendToPage({ type: 'hspx-stats' });
  const st = $('status');
  if (!resp) {
    st.textContent = 'এই পাতায় HsP-EX চলছে না (chrome:// বা সমর্থিত নয়)';
    st.className = 'status err';
    $('hate').textContent = '–';
    $('non').textContent = '–';
    $('total').textContent = '–';
    return;
  }
  st.textContent = resp.pending > 0
    ? '✓ সক্রিয় — মডেল যাচাই চলছে: ' + resp.pending + 'টি…'
    : '✓ এই পাতায় সক্রিয়';
  st.className = 'status ok';
  $('hate').textContent = resp.hate;
  $('non').textContent = resp.non;
  $('total').textContent = resp.total;
}

async function checkApi(silent) {
  const url = ($('apiUrl').value || DEFAULT_API).trim();
  const st = $('apiStatus');
  if (!silent) { st.textContent = 'সার্ভার যাচাই চলছে…'; st.className = 'status'; }
  const resp = await sendToBackground({ type: 'hspx-api-health', apiUrl: url });
  if (resp && resp.ok) {
    st.textContent = '✓ মডেল সংযুক্ত: ' + (resp.model || 'model') +
      (resp.threshold ? ' | threshold ' + resp.threshold : '') +
      (resp.loaded ? '' : ' (লোড হচ্ছে…)');
    st.className = 'status ok';
    return true;
  }
  st.textContent = '✗ সার্ভার পাওয়া যায়নি — server.py চালু করুন (লেক্সিকন মোডে চলবে)';
  st.className = 'status err';
  return false;
}

async function init() {
  const tab = await getTab();
  tabId = tab ? tab.id : null;

  const {
    enabled = true, threshold = 0.5, apiUrl = '', apiOn = false
  } = await chrome.storage.local.get({
    enabled: true, threshold: 0.5, apiUrl: '', apiOn: false
  });

  $('toggle').checked = enabled;
  $('thr').value = threshold;
  $('thrval').textContent = Number(threshold).toFixed(2);
  $('toggle2').textContent = enabled ? 'ব্যাজ লুকান' : 'ব্যাজ দেখান';

  $('apiToggle').checked = !!apiOn;
  $('apiUrl').value = apiUrl || DEFAULT_API;

  if (apiOn) await checkApi(true);
  else {
    $('apiStatus').textContent = 'মডেল API বন্ধ — চলছে অন-ডিভাইস লেক্সিকন ইঞ্জিন।';
    $('apiStatus').className = 'status';
  }

  await refreshStats();
  timer = setInterval(refreshStats, 1500);
}

$('toggle').addEventListener('change', async (e) => {
  const on = e.target.checked;
  await chrome.storage.local.set({ enabled: on });
  $('toggle2').textContent = on ? 'ব্যাজ লুকান' : 'ব্যাজ দেখান';
  setTimeout(refreshStats, 400);
});

$('toggle2').addEventListener('click', async () => {
  const { enabled = true } = await chrome.storage.local.get({ enabled: true });
  const on = !enabled;
  $('toggle').checked = on;
  await chrome.storage.local.set({ enabled: on });
  $('toggle2').textContent = on ? 'ব্যাজ লুকান' : 'ব্যাজ দেখান';
  setTimeout(refreshStats, 400);
});

$('apiToggle').addEventListener('change', async (e) => {
  const on = e.target.checked;
  const url = ($('apiUrl').value || DEFAULT_API).trim();
  await chrome.storage.local.set({ apiOn: on, apiUrl: url });
  if (on) await checkApi(false);
  else {
    $('apiStatus').textContent = 'মডেল API বন্ধ — চলছে অন-ডিভাইস লেক্সিকন ইঞ্জিন।';
    $('apiStatus').className = 'status';
  }
  setTimeout(refreshStats, 600);
});

$('testApi').addEventListener('click', async () => {
  const url = ($('apiUrl').value || DEFAULT_API).trim();
  await chrome.storage.local.set({ apiUrl: url });
  await checkApi(false);
});

let apiSaveTimer = null;
$('apiUrl').addEventListener('input', () => {
  clearTimeout(apiSaveTimer);
  apiSaveTimer = setTimeout(() => {
    chrome.storage.local.set({ apiUrl: ($('apiUrl').value || '').trim() });
  }, 500);
});

let thrTimer = null;
$('thr').addEventListener('input', (e) => {
  const v = Number(e.target.value);
  $('thrval').textContent = v.toFixed(2);
  clearTimeout(thrTimer);
  thrTimer = setTimeout(() => chrome.storage.local.set({ threshold: v }), 150);
});

$('rescan').addEventListener('click', async () => {
  $('rescan').textContent = 'স্ক্যান হচ্ছে…';
  await sendToPage({ type: 'hspx-rescan' });
  setTimeout(async () => {
    await refreshStats();
    $('rescan').textContent = 'আবার স্ক্যান করুন';
  }, 1200);
});

document.addEventListener('unload', () => { if (timer) clearInterval(timer); });

init();
