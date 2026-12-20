# HsP-EX — Hate Speech Patrol Extension (+ Model Server)

Facebook ও অন্যান্য ওয়েবসাইটে প্রতিটি পোস্ট/কমেন্টে **HATE / NON-HATE** চিহ্ন
দেখায় — থিসিসের *"Multilingual and Code-Mixed Hate Speech Detection"* কাজ থেকে
তৈরি। দুইটি ইঞ্জিন দিয়ে কাজ করে:

| ইঞ্জিন | কীভাবে চলে | কখন ব্যবহার হয় |
|---|---|---|
| **মডেল (BanglaBERT)** | আপনার লোকাল `server.py` থিসিসের ফাইন-টিউনড মডেল চালায়, এক্সটেনশন সেখনে থেকে ফল নেয় | পপ-আপে "মডেল API" চালু থাকলে ও সার্ভার চালু থাকলে |
| **লেক্সিকন** | ব্রাউজারেই বাংলা/Banglish/ইংরেজি শব্দভাণ্ডার দিয়ে হিসাব | সার্ভার বন্ধ থাকলে **স্বয়ংক্রিয়ভাবে** ফলব্যাক |

```
[Facebook পোস্ট] → HsP-EX এক্সটেনশন → (API চালু থাকলে) background.js
                                      ↓
                        http://127.0.0.1:8000  ← model-server/server.py
                                      ↓
                    আপনার Drive-এর banglabert/ মডেল (657 MB)
```

---

## A. এক্সটেনশন ইনস্টল (একবার)

1. `HsP-EX.zip` অনসিপ করুন → `HsP-EX/` ফোল্ডার।
2. Chrome-এ `chrome://extensions` → উপরে ডানে **Developer mode** চালু।
3. **Load unpacked** → `HsP-EX` ফোল্ডার সিলেক্ট।
4. Facebook/X/YouTube খুললে পোস্টে ব্যাজ দেখা যাবে (এখনও লেক্সিকন ইঞ্জিনে)।

## B. মডেল সার্ভার চালু করা (মডেল যোগ করার মূল ধাপ)

আপনার Drive ফোল্ডারে (link-2) **`banglabert/`** — এটি পূর্ণাঙ্গ HuggingFace মডেল
(`model.safetensors` 657 MB + config + tokenizer)। এটিই এক্সটেনশনে ব্যবহার হবে।

**১. মডেল ডাউনলোড:** Drive থেকে `banglabert` ফোল্ডারটি ডাউনলোড করে যেকোনো জায়গায়
রাখুন, যেমন:
```
C:\hspex\model\banglabert\     ← config.json, model.safetensors, tokenizer...
```
(সব ফাইল একসাথে থাকতে হবে — ফোল্ডার গুলো একসাথে ডাউনলোড করুন)

**২. Python প্রয়োজন** (৩.৯+)। তারপর টার্মিনালে:
```bash
cd HsP-EX\model-server
pip install -r requirements.txt
```

**৩. সার্ভার চালু:**
```bash
python server.py --model "C:\hspex\model\banglabert" --threshold 0.55
```
সফল হলে দেখবেন:
```
[HsP-EX] মডেল লোড সম্পন্ন ✓
url      : http://127.0.0.1:8000
```
ব্রাউজারে `http://127.0.0.1:8000/health` খুলে যাচাই করা যায়। **সার্ভার খালি রাখুন**
(বন্ধ করলে এক্সটেনশন নিজে থেকে লেক্সিকনে চলে যাবে)।

**৪. এক্সটেনশনে মডেল চালু:**
- টুলবারে HsP-EX আইকনে ক্লিক → পপ-আপ
- **মডেল API** সুইচ **চালু** করুন (URL `http://127.0.0.1:8000` ডিফল্ট)
- **যাচাই** চাপলে: `✓ মডেল সংযুক্ত: banglabert | threshold 0.55`
- এখন প্রতিটি ব্যাজের পাশে হলুদ ছোট ডট থাকবে = মডেল-দেওয়া ফলাফল

## C. Threshold (থিসিসের আসল মান)

| মডেল | threshold | কমান্ডে |
|---|---|---|
| **BanglaBERT** (প্রস্তাবিত) | **0.55** | `--threshold 0.55` |
| TinyLlama (সেরা স্কোর) | 0.57 | `--threshold 0.57` |
| GPT-2 | 0.95 | `--threshold 0.95` |

> **TinyLlama-এর সতর্কতা:** Drive-এর `tinyllama/` ফোল্ডার শুধু **LoRA adapter**
> (৪.৫ MB) — এর সাথে HuggingFace থেকে বেস মডেল `TinyLlama/TinyLlama-1.1B-Chat-v1.0`
> নামা লাগবে + `peft` প্যাকেজ। ডেমোর জন্য **BanglaBERT সবচেয়ে সহজ ও দ্রুত**
> (পূর্ণ মডেল, CPU-তেও চলে)।

## D. সমস্যা সমাধান

| সমস্যা | সমাধান |
|---|---|
| পপ-আপে `✗ সার্ভার পাওয়া যায়নি` | `server.py` চালু আছে কিনা দেখুন; URL ঠিক আছে কিনা (`:8000`) |
| Windows firewall alert | "ব্যক্তিগত নেটওয়ার্ক"-এ **Allow** দিন |
| `pip install` ধীর | `pip install -r requirements.txt -i https://pypi.tuna.tsinghua.edu.cn/simple` (mirror) |
| CPU-তে প্রতি ব্যাজ ধীর (~০.৫–১ সে.) | স্বাভাবিক; প্রথম রিকোয়েস্টে মডেল লোড হলে পরে দ্রুত হয় |
| ব্যাজ `⋯ যাচাই চলছে…` থেকে যায় | সার্ভার বন্ধ হয়ে গেছে → "আবার স্ক্যান" চাপুন (লেক্সিকনে আসবে) |
| ভুল শাসন কমাতে | `classifier.js`-এর `TERMS`-এ শব্দ যোগ করুন |

## E. ফাইল তালিকা

| ফাইল | কাজ |
|---|---|
| `manifest.json` | Extension config (MV3, localhost permission) |
| `background.js` | মডেল সার্ভারের সাথে যোগাযোগ (CORS-safe proxy) |
| `content.js` | পোস্ট খোঁজে, মডেল/লেক্সিকন ফলে ব্যাজ বসায়, auto-fallback |
| `classifier.js` | বাংলা/Banglish/ইংরেজি lexicon ইঞ্জিন (ফলব্যাক) |
| `popup.html/js` | পপ-আপ: সুইচ, স্ট্যাটস, threshold, **মডেল API সেটিংস** |
| `model-server/server.py` | আপনার মডেল চালায় (torch + transformers) |
| `model-server/requirements.txt` | `pip install -r requirements.txt` |
| `demo.html` | ইনস্টল ছাড়া লেক্সিকন ডেমো |

---
সত্য কথা: মডেল-ইনফারেন্স ব্রাউজারে চলে না (Chrome extension-এ safetensors/PyTorch
চালানো যায় না) — তাই লোকাল সার্ভার ব্রিজ বানানো হয়েছে। সার্ভার ছাড়া এক্সটেনশন
আগের মতোই লেক্সিকনে কাজ করবে। — SMUCT, ডিসেম্বর ২০২৬।
