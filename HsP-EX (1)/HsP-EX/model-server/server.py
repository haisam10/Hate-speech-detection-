#!/usr/bin/env python3
"""
HsP-EX Model Server
===================
Runs your thesis fine-tuned model (BanglaBERT / GPT-2 / mBERT) locally and
serves it over HTTP for the HsP-EX Chrome extension.

Usage:
    pip install -r requirements.txt
    python server.py --model "C:\\path\\to\\banglabert"
    python server.py --model ./banglabert --threshold 0.55 --port 8000

Endpoints:
    GET  /health    -> {"status":"ok","model":...,"threshold":...,"loaded":bool}
    POST /classify  -> {"text":..., "score":0..1, "label":"hate"|"non-hate", ...}
                       score = P(Hate); label uses threshold (default 0.55)

Mock mode (no torch needed, for wiring tests):
    python server.py --mock
"""
import argparse
import hashlib
import json
import os
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

# ---------------------------------------------------------------- globals
MODEL_DIR = ""
MODEL_NAME = ""
THRESHOLD = 0.55
PORT = 8000
MOCK = False
HATE_IDX = 1  # from config.json id2label: {"0":"Non-hate","1":"Hate"}

_model = None
_tokenizer = None
_load_error = None
_lock = threading.Lock()


def _resolve_hate_index(model_dir):
    """Read config.json id2label and find the Hate index."""
    cfg_path = os.path.join(model_dir, "config.json")
    try:
        with open(cfg_path, "r", encoding="utf-8") as f:
            cfg = json.load(f)
        id2label = {int(k): str(v).lower() for k, v in cfg.get("id2label", {}).items()}
        for idx, name in id2label.items():
            if "hate" in name and "non" not in name and "non-hate" not in name:
                return idx
        return 1
    except Exception:
        return 1


def load_model():
    """Lazy-load the model on first use (keeps /health instant)."""
    global _model, _tokenizer, _load_error, HATE_IDX, MODEL_NAME
    if _model is not None:
        return
    if _load_error:
        raise RuntimeError(_load_error)
    try:
        from transformers import AutoModelForSequenceClassification, AutoTokenizer
    except ImportError:
        _load_error = (
            "transformers ইনস্টল নেই। চালান:\n"
            "    pip install -r requirements.txt"
        )
        raise RuntimeError(_load_error)
    if not MODEL_DIR or not os.path.isdir(MODEL_DIR):
        _load_error = f"মডেল ফোল্ডার পাওয়া যায়নি: {MODEL_DIR!r}"
        raise RuntimeError(_load_error)

    HATE_IDX = _resolve_hate_index(MODEL_DIR)
    MODEL_NAME = os.path.basename(os.path.abspath(MODEL_DIR)) or MODEL_DIR
    print(f"[HsP-EX] মডেল লোড হচ্ছে: {MODEL_DIR}  (Hate index = {HATE_IDX})")
    _tokenizer = AutoTokenizer.from_pretrained(MODEL_DIR)
    _model = AutoModelForSequenceClassification.from_pretrained(MODEL_DIR)
    _model.eval()
    print("[HsP-EX] মডেল লোড সম্পন্ন ✓")


def hate_probability(text: str) -> float:
    if MOCK:
        h = int(hashlib.sha256(text.encode("utf-8")).hexdigest(), 16)
        return (h % 1000) / 1000.0
    load_model()
    import torch

    with _lock:
        enc = _tokenizer(
            text,
            return_tensors="pt",
            truncation=True,
            max_length=256,
            padding=True,
        )
        with torch.no_grad():
            logits = _model(**enc).logits
        probs = torch.softmax(logits, dim=-1)[0]
        return float(probs[HATE_IDX].item())


# ---------------------------------------------------------------- HTTP
class Handler(BaseHTTPRequestHandler):
    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")

    def _json(self, obj, code=200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self._cors()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.end_headers()

    def do_GET(self):
        if self.path.rstrip("/") in ("/health", ""):
            self._json({
                "status": "ok",
                "model": MODEL_NAME or ("mock" if MOCK else ""),
                "threshold": THRESHOLD,
                "loaded": _model is not None or MOCK,
                "mock": MOCK,
            })
        else:
            self._json({"error": "not found"}, 404)

    def do_POST(self):
        if self.path.rstrip("/") != "/classify":
            self._json({"error": "not found"}, 404)
            return
        try:
            n = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(n) if n else b"{}"
            data = json.loads(raw.decode("utf-8") or "{}")
            text = str(data.get("text", "")).strip()
        except Exception:
            self._json({"error": "bad request"}, 400)
            return
        if not text:
            self._json({"error": "empty text"}, 400)
            return
        try:
            score = hate_probability(text)
        except Exception as e:  # model missing / torch error
            self._json({"error": str(e)}, 500)
            return
        label = "hate" if score >= THRESHOLD else "non-hate"
        self._json({
            "text": text[:200],
            "score": round(score, 4),
            "label": label,
            "threshold": THRESHOLD,
            "model": MODEL_NAME or ("mock" if MOCK else ""),
        })

    def log_message(self, fmt, *args):  # quiet default logs
        pass


def main():
    global MODEL_DIR, THRESHOLD, PORT, MOCK, MODEL_NAME
    ap = argparse.ArgumentParser(description="HsP-EX model server")
    ap.add_argument("--model", default=os.environ.get("HSPX_MODEL_DIR", ""),
                    help="fine-tuned model folder (contains config.json)")
    ap.add_argument("--threshold", type=float,
                    default=float(os.environ.get("HSPX_THRESHOLD", "0.55")),
                    help="hate threshold (BanglaBERT=0.55, GPT-2=0.95, TinyLlama=0.57)")
    ap.add_argument("--port", type=int,
                    default=int(os.environ.get("HSPX_PORT", "8000")))
    ap.add_argument("--mock", action="store_true",
                    help="run without torch (wiring test only)")
    args = ap.parse_args()

    MODEL_DIR = args.model
    THRESHOLD = args.threshold
    PORT = args.port
    MOCK = args.mock
    MODEL_NAME = ("mock" if MOCK else
                  (os.path.basename(os.path.abspath(MODEL_DIR)) if MODEL_DIR else ""))

    print("=" * 58)
    print("  HsP-EX Model Server")
    print("=" * 58)
    if MOCK:
        print("  mode     : MOCK (কোনো মডেল ছাড়াই — শুধু ওয়্যারিং টেস্ট)")
    else:
        print(f"  model    : {MODEL_DIR or '(সেট করা নেই — --model দিন)'}")
        if not MODEL_DIR:
            print("  WARNING  : --model ছাড়া সার্ভার শুরু হবে কিন্তু")
            print("             /classify 500 দেবে।")
    print(f"  threshold: {THRESHOLD}")
    print(f"  url      : http://127.0.0.1:{PORT}")
    print("-" * 58)
    print("  চেক করতে ব্রাউজারে খুলুন: http://127.0.0.1:%d/health" % PORT)
    print("  বন্ধ করতে: Ctrl+C")
    print("=" * 58)

    if not MOCK and MODEL_DIR:
        try:
            load_model()
        except Exception as e:
            print(f"[HsP-EX] মডেল লোড ব্যর্থ: {e}")
            print("[HsP-EX] সার্ভার তবু চালু থাকবে; /classify সমস্যা দেখাবে।")

    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n[HsP-EX] সার্ভার বন্ধ হয়েছে।")
        server.server_close()


if __name__ == "__main__":
    main()
