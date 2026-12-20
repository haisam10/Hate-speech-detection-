/*
 * HsP-EX content script v1.1
 * Two engines:
 *   1) MODEL  — local server (BanglaBERT etc.) via background proxy
 *   2) LEXICON — on-device fallback (classifier.js)
 * Auto-falls back to lexicon when the server is unreachable.
 */
(function () {
  'use strict';
  if (window.__hspxLoaded) return;
  window.__hspxLoaded = true;

  let enabled = true;
  let threshold = 0.5;
  let apiUrl = '';
  let apiOn = false;
  let apiDead = false;          // set true after first network failure
  const apiCache = new Map();   // normalized text -> score (model results)

  const GENERIC = [
    '[role="article"]',
    'article',
    'shreddit-post'
  ];
  const SPECIFIC = [
    '[data-testid="comment"]',
    '[data-testid="post"]',
    '#content-text',
    'ytd-comment-thread-renderer',
    '.Comment'
  ];
  const ALL_SEL = GENERIC.concat(SPECIFIC).join(',');

  function isSeen(el) { return el.dataset.hspxSeen === '1'; }
  function markSeen(el) { try { el.dataset.hspxSeen = '1'; } catch (e) {} }
  function unsee(el) { try { delete el.dataset.hspxSeen; } catch (e) {} }

  function badgeInner(score, th, engine) {
    const hate = score >= th;
    const pct = Math.round((hate ? score : 1 - score) * 100);
    const cls = hate ? 'hspx-hate' : 'hspx-ok';
    const txt = (hate ? '✕ HATE ' : '✓ NON-HATE ') + pct + '%';
    return '<span class="hspx-badge ' + cls + '">' + txt +
      (engine === 'model' ? ' <i class="hspx-dot"></i>' : '') + '</span>';
  }

  const PENDING_HTML = '<span class="hspx-badge hspx-pending">⋯ যাচাই চলছে…</span>';

  function extractText(el) {
    let t = '';
    try { t = el.innerText || ''; } catch (e) { t = ''; }
    if (!t) { try { t = el.textContent || ''; } catch (e) { t = ''; } }
    t = t.replace(/(?:✕|✓)\s*(?:NON-)?HATE\s*\d+%/g, ' ')
         .replace(/⋯\s*যাচাই চলছে…/g, ' ');
    return t.replace(/\s+/g, ' ').trim();
  }

  function makeWrap(el, inner, dataset) {
    el.querySelectorAll('[data-hspx]').forEach(n => n.remove());
    const wrap = document.createElement('span');
    wrap.setAttribute('data-hspx', '1');
    for (const k in dataset) wrap.dataset[k] = String(dataset[k]);
    wrap.innerHTML = inner;
    const anchor = el.firstElementChild;
    if (anchor) anchor.insertAdjacentElement('beforebegin', wrap);
    else el.insertAdjacentElement('afterbegin', wrap);
    return wrap;
  }

  function setWrapTitle(wrap, score, engine, hits) {
    wrap.title = 'HsP-EX ' + (engine === 'model' ? 'মডেল স্কোর' : 'লেক্সিকন স্কোর') +
      ': ' + Number(score).toFixed(2) +
      ' | threshold: ' + threshold.toFixed(2) +
      (engine === 'model' ? ' | engine: ' + (wrap.dataset.model || 'model') : '') +
      (hits && hits.length ? ' | hits: ' + hits.slice(0, 6).join(', ') : '');
  }

  function process(el) {
    if (!enabled || isSeen(el)) return;
    const text = extractText(el);
    markSeen(el);
    if (text.length < 8) return;

    const lex = HsPX.classify(text);           // always computed (fallback + tooltip)
    const key = HsPX.normalize(text);

    // 1) cached model result
    if (apiOn && !apiDead && apiCache.has(key)) {
      const s = apiCache.get(key);
      const w = makeWrap(el, badgeInner(s, threshold, 'model'), { score: s, engine: 'model' });
      setWrapTitle(w, s, 'model');
      return;
    }

    // 2) model mode -> pending badge + async classify
    if (apiOn && apiUrl && !apiDead) {
      const w = makeWrap(el, PENDING_HTML, { pending: '1', lex: lex.score });
      w.title = 'HsP-EX: মডেল দিয়ে যাচাই চলছে…';
      requestModel(el, text, key, lex);
      return;
    }

    // 3) lexicon mode
    const w = makeWrap(el, badgeInner(lex.score, threshold, 'lexicon'),
      { score: lex.score, engine: 'lexicon' });
    setWrapTitle(w, lex.score, 'lexicon', lex.hits);
  }

  function requestModel(el, text, key, lex) {
    chrome.runtime.sendMessage({ type: 'hspx-api-classify', apiUrl: apiUrl, text: text },
      (resp) => {
        if (chrome.runtime.lastError) { onModelError(el, key, lex); return; }
        if (!resp || !resp.ok) { onModelError(el, key, lex); return; }
        const s = Math.max(0, Math.min(1, Number(resp.score)));
        apiCache.set(key, s);
        // element may have been re-rendered or removed
        if (!document.contains(el)) return;
        const w = makeWrap(el, badgeInner(s, threshold, 'model'),
          { score: s, engine: 'model', model: resp.model || '' });
        setWrapTitle(w, s, 'model');
      });
  }

  function onModelError(el, key, lex) {
    apiDead = true; // stop calling the server for this page load
    upgradePendingToLexicon();
    if (!document.contains(el)) return;
    const w = makeWrap(el, badgeInner(lex.score, threshold, 'lexicon'),
      { score: lex.score, engine: 'lexicon' });
    setWrapTitle(w, lex.score, 'lexicon', lex.hits);
  }

  function upgradePendingToLexicon() {
    document.querySelectorAll('[data-hspx][data-pending]').forEach(w => {
      const host = w.closest(ALL_SEL);
      if (!host) return;
      const lex = parseFloat(w.dataset.lex || '0');
      const wrap = document.createElement('span');
      wrap.setAttribute('data-hspx', '1');
      wrap.dataset.score = String(lex);
      wrap.dataset.engine = 'lexicon';
      wrap.innerHTML = badgeInner(lex, threshold, 'lexicon');
      setWrapTitle(wrap, lex, 'lexicon');
      w.replaceWith(wrap);
    });
  }

  function scan() {
    if (!enabled) return;
    const nodes = document.querySelectorAll(ALL_SEL);
    let i = 0;
    (function step() {
      if (!enabled) return;
      const end = Math.min(i + 40, nodes.length);
      for (; i < end; i++) {
        const el = nodes[i];
        if (document.contains(el)) process(el);
      }
      if (i < nodes.length) setTimeout(step, 30);
    })();
  }

  function refreshLabels() {
    document.querySelectorAll('[data-hspx]').forEach(w => {
      if (w.dataset.pending) return; // keep pending as-is
      const score = parseFloat(w.dataset.score || '0');
      const engine = w.dataset.engine || 'lexicon';
      w.innerHTML = badgeInner(score, threshold, engine);
      setWrapTitle(w, score, engine);
    });
  }

  function removeBadges() {
    document.querySelectorAll('[data-hspx]').forEach(n => n.remove());
  }

  function hardRescan() {
    removeBadges();
    document.querySelectorAll(ALL_SEL).forEach(unsee);
    scan();
  }

  function stats() {
    let hate = 0, non = 0, pending = 0;
    document.querySelectorAll('[data-hspx]').forEach(w => {
      if (w.dataset.pending) { pending++; return; }
      const s = parseFloat(w.dataset.score || '0');
      if (s >= threshold) hate++; else non++;
    });
    return { hate, non, pending, total: hate + non };
  }

  // ---- dynamic content observer ----
  let pendingTimer = false;
  const mo = new MutationObserver(() => {
    if (!enabled || pendingTimer) return;
    pendingTimer = true;
    setTimeout(() => { pendingTimer = false; scan(); }, 400);
  });

  function startWatching() {
    mo.observe(document.documentElement, { childList: true, subtree: true });
    scan();
  }
  function stopWatching() {
    mo.disconnect();
    removeBadges();
  }

  // ---- storage sync ----
  const DEFAULTS = { enabled: true, threshold: 0.5, apiUrl: '', apiOn: false };
  chrome.storage.local.get(DEFAULTS, (r) => {
    enabled = !!r.enabled;
    threshold = Number(r.threshold) || 0.5;
    apiUrl = String(r.apiUrl || '');
    apiOn = !!r.apiOn && !!apiUrl;
    if (enabled) startWatching();
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.enabled) {
      enabled = !!changes.enabled.newValue;
      if (enabled) startWatching(); else stopWatching();
    }
    if (changes.threshold) {
      threshold = Number(changes.threshold.newValue) || 0.5;
      refreshLabels();
    }
    if (changes.apiUrl || changes.apiOn) {
      if (changes.apiUrl) apiUrl = String(changes.apiUrl.newValue || '');
      if (changes.apiOn) apiOn = !!changes.apiOn.newValue;
      apiOn = apiOn && !!apiUrl;
      apiDead = false;
      apiCache.clear();
      if (enabled) hardRescan(); // re-classify with new engine
    }
  });

  // ---- messages from popup ----
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.type === 'hspx-stats') { sendResponse(stats()); return false; }
    if (msg.type === 'hspx-rescan') {
      apiDead = false;
      hardRescan();
      sendResponse({ ok: true });
      return false;
    }
    return false;
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startWatching, { once: true });
  } else {
    startWatching();
  }
})();
