/*
 * HsP-EX — hate speech classifier (rule/lexicon based)
 * Supports: Bangla script, Banglish (romanized Bangla), English.
 * Output: score 0..1  (score >= threshold => HATE)
 *
 * NOTE: This is a lightweight on-device lexicon classifier for the demo
 * extension. The full thesis models (BanglaBERT / GPT-2 / TinyLlama)
 * require a server API and can be plugged in later.
 */
const HsPX = (function () {
  'use strict';

  // [term, weight]
  const TERMS = [
    // ---------- Bangla: violence / threat ----------
    ['হত্যা', 0.45], ['খুন', 0.45], ['মেরে দেব', 0.50], ['মেরে দিব', 0.50],
    ['মেরে দেওয়া', 0.45], ['মারব', 0.45], ['মারছে', 0.45], ['মারবে', 0.45],
    ['জ্বালাও', 0.45], ['জ্বলাও', 0.45], ['পোড়াব', 0.45], ['গুলি কর', 0.50],
    ['বোমা হামলা', 0.50], ['ধ্বংস কর', 0.40], ['হাজার বার মারব', 0.50],

    // ---------- Bangla: strong abuse ----------
    ['মাদারচোদা', 0.50], ['বোকাচোদা', 0.45], ['মাগি', 0.42], ['গান্ডু', 0.42],
    ['লোডা', 0.40], ['রাঁড়', 0.40], ['টোকাই', 0.38], ['চোদা', 0.36],
    ['হারামখোর', 0.35], ['হারামি', 0.32], ['বাঁদর', 0.30], ['বেইমান', 0.25],
    ['লজ্জাজনক', 0.25], ['বান্ডা', 0.35],

    // ---------- Bangla: mild insult ----------
    ['বোকা', 0.15], ['মূর্খ', 0.18], ['পাগল', 0.15],

    // ---------- Bangla: dehumanize (weak alone, strong near identity) ----------
    ['পোকা', 0.15], ['জন্তু', 0.15], ['আততায়ী', 0.30], ['দুর্বৃত্ত', 0.25],
    ['নরকীয়', 0.25], ['অসভ্য', 0.20],

    // ---------- Banglish: strong abuse ----------
    ['madarchod', 0.50], ['bokchod', 0.45], ['bokachoda', 0.45], ['gandu', 0.42],
    ['magi', 0.40], ['loda', 0.40], ['randi', 0.40], ['choda', 0.36],
    ['haramkhor', 0.35], ['harami', 0.32], ['gadha', 0.30], ['kutta', 0.30],
    ['badr', 0.25], ['bandor', 0.25], ['bokcho', 0.40],

    // ---------- Banglish: violence ----------
    ['marbo', 0.45], ['mere debo', 0.50], ['mere dibo', 0.50], ['khun', 0.38],
    ['jolao', 0.35], ['dhangsho', 0.35], ['guli korb', 0.45], ['marbo tor', 0.45],

    // ---------- English: violence / threat ----------
    ['kill yourself', 0.55], ['kill you', 0.50], ['kill him', 0.50],
    ['kill them', 0.50], ['i will kill', 0.55], ['go die', 0.45],
    ['die in a fire', 0.50], ['hang you', 0.50], ['shoot you', 0.50],
    ['lynch', 0.45], ['kys', 0.50],

    // ---------- English: slurs / strong abuse ----------
    ['nigger', 0.50], ['nigga', 0.50], ['faggot', 0.45], ['retard', 0.35],
    ['whore', 0.40], ['slut', 0.40], ['motherfucker', 0.40],
    ['son of a bitch', 0.45], ['bastard', 0.30], ['asshole', 0.30],
    ['dickhead', 0.30], ['go back to your country', 0.45], ['terrorist', 0.25],

    // ---------- English: mild / profanity ----------
    ['fuck you', 0.40], ['fucking', 0.25], ['shit', 0.18], ['damn', 0.10],
    ['stupid', 0.12], ['ugly', 0.12], ['disgusting', 0.15], ['idiot', 0.18]
  ];

  // identity / group words (used with context-window patterns)
  const IDENTITY = [
    'মুসলমান', 'হিন্দু', 'খ্রিস্টান', 'বৌদ্ধ', 'ইহুদি', 'জিহাদি',
    'চাকমা', 'মারমা', 'গারো', 'ত্রিপুরা', 'হাজং', 'সাঁওতাল',
    'রাখাইন', 'রোয়াইঙ্গা', 'নামশূদ্র', 'রাজাকার', 'মুক্তিবাহিনী',
    'muslim', 'hindu', 'christian', 'jewish', 'jew', 'immigrant',
    'refugee', 'bangladeshi'
  ];

  // terms that become HATE-worthy when they appear near an identity word
  const NEAR_HATE = [
    'পোকা', 'জন্তু', 'আততায়ী', 'দুর্বৃত্ত', 'নরকীয়', 'হারামি', 'বেইমান',
    'মাগি', 'গান্ডু', 'বোকাচোদা', 'মাদারচোদা', 'চোদা', 'রাঁড়',
    'হত্যা', 'খুন', 'মারব', 'মারছে', 'জ্বালাও', 'পোড়াব',
    'gandu', 'magi', 'harami', 'kutta', 'gadha', 'randi', 'marbo', 'khun',
    'kill', 'die', 'terrorist', 'go back'
  ];

  const LATIN_RE = {};
  function esc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function latinRe(term) {
    if (!LATIN_RE[term]) {
      const body = term.split(/\s+/).map(esc).join('\\s+');
      LATIN_RE[term] = new RegExp('(?:^|[^a-z0-9])(' + body + ')(?=[^a-z0-9]|$)', 'i');
    }
    return LATIN_RE[term];
  }
  function isLatin(t) { return /^[\x00-\x7F\s]+$/.test(t); }

  function normalize(s) {
    return String(s || '')
      .toLowerCase()
      .replace(/[\u200c\u200d]/g, '')   // ZWNJ / ZWJ
      .replace(/\u09df/g, '\u09af')     // য় -> য
      .replace(/\s+/g, ' ')
      .trim();
  }

  /**
   * Classify a text.
   * @returns {{score:number, hits:string[]}} score in 0..1
   */
  function classify(rawText) {
    const text = normalize(rawText);
    if (!text || text.length < 6) return { score: 0, hits: [] };

    let score = 0;
    const hits = [];

    for (const [term, w] of TERMS) {
      let matched = false;
      if (isLatin(term)) {
        matched = latinRe(term).test(text);
      } else {
        matched = text.includes(term);
      }
      if (matched) {
        score += w;
        hits.push(term);
      }
    }

    // context pattern: identity word within a window of a hateful term
    let bonus = 0;
    for (const id of IDENTITY) {
      const idNorm = normalize(id);
      if (!idNorm) continue;
      let idx = text.indexOf(idNorm);
      while (idx !== -1) {
        const win = text.slice(Math.max(0, idx - 40), idx + idNorm.length + 40);
        for (const nh of NEAR_HATE) {
          const found = isLatin(nh) ? latinRe(nh).test(win) : win.includes(nh);
          if (found) {
            bonus = Math.min(0.6, bonus + 0.4);
            hits.push(id + ' + ' + nh);
            break;
          }
        }
        idx = text.indexOf(idNorm, idx + idNorm.length);
        if (bonus >= 0.6) break;
      }
      if (bonus >= 0.6) break;
    }
    score += bonus;

    score = Math.max(0, Math.min(1, score));
    return { score: Math.round(score * 100) / 100, hits };
  }

  return { classify, normalize };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = HsPX;
}
