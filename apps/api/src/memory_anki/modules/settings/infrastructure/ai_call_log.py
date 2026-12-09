"""AI 调用记录：每次调用（含自动切换备用中转站的每一次尝试）记一行。

存成日志缓存目录下的 JSONL 文件，不进数据库：后台出题线程写日志时不会去抢
SQLite 的写锁，清空也不影响学习数据。只记元信息（场景、中转站、模型、耗时、
成败、字数），不记提示词和回答正文，也绝不记密钥。
"""

from __future__ import annotations

import json
import threading
import time
from collections import Counter
from pathlib import Path
from typing import Any

from memory_anki.core.config import CACHE_DIR

KEEP_LINES = 800
TRIM_AT_LINES = 1_200
SCENES = {"remediation": "补漏出题", "preview": "预习出题", "ask": "AI 问", "test": "测试连接"}

_lock = threading.Lock()
_line_count: int | None = None


def log_path() -> Path:
    return CACHE_DIR / "ai_call_logs" / "calls.jsonl"


def _clip(value: Any, limit: int) -> str:
    text = str(value or "").replace("\n", " ").strip()
    return text if len(text) <= limit else text[: limit - 1] + "…"


def append(entry: dict[str, Any]) -> None:
    global _line_count
    scene = str(entry.get("scene") or "")
    row = {
        "ts": round(float(entry.get("ts") or time.time()), 3),
        "scene": scene if scene in SCENES else "other",
        "label": _clip(entry.get("label"), 80),
        "relay": _clip(entry.get("relay"), 60),
        "model": _clip(entry.get("model"), 120),
        "effort": _clip(entry.get("effort"), 16),
        "ok": bool(entry.get("ok")),
        "latency_ms": max(0, int(entry.get("latency_ms") or 0)),
        "error": _clip(entry.get("error"), 300),
        "prompt_chars": max(0, int(entry.get("prompt_chars") or 0)),
        "reply_chars": max(0, int(entry.get("reply_chars") or 0)),
        "reasoning_tokens": max(0, int(entry.get("reasoning_tokens") or 0)),
        "attempt": max(1, int(entry.get("attempt") or 1)),
        "stopped": bool(entry.get("stopped")),
    }
    path = log_path()
    with _lock:
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("a", encoding="utf-8") as handle:
            handle.write(json.dumps(row, ensure_ascii=False) + "\n")
        if _line_count is None:
            _line_count = sum(1 for _ in path.open(encoding="utf-8"))
        else:
            _line_count += 1
        if _line_count > TRIM_AT_LINES:
            lines = path.read_text(encoding="utf-8").splitlines()[-KEEP_LINES:]
            path.write_text("\n".join(lines) + "\n", encoding="utf-8")
            _line_count = len(lines)


def _rows() -> list[dict[str, Any]]:
    path = log_path()
    if not path.exists():
        return []
    rows: list[dict[str, Any]] = []
    with _lock:
        text = path.read_text(encoding="utf-8")
    for line in text.splitlines():
        try:
            value = json.loads(line)
        except ValueError:
            continue
        if isinstance(value, dict):
            rows.append(value)
    return rows


def read(*, limit: int = 200, scene: str = "", failed_only: bool = False) -> dict[str, Any]:
    rows = _rows()
    day_ago = time.time() - 86_400
    recent = [row for row in rows if float(row.get("ts") or 0) >= day_ago]
    ok_latencies = [int(row.get("latency_ms") or 0) for row in recent if row.get("ok")]
    per_relay: dict[str, Counter[str]] = {}
    latency_sum: Counter[str] = Counter()
    for row in recent:
        relay = str(row.get("relay") or "")
        counter = per_relay.setdefault(relay, Counter())
        counter["calls"] += 1
        if row.get("ok"):
            counter["ok"] += 1
            latency_sum[relay] += int(row.get("latency_ms") or 0)
    summary = {
        "calls_24h": len(recent),
        "ok_24h": sum(1 for row in recent if row.get("ok")),
        "failed_24h": sum(1 for row in recent if not row.get("ok") and not row.get("stopped")),
        "fallback_24h": sum(1 for row in recent if int(row.get("attempt") or 1) > 1 and row.get("ok")),
        "avg_latency_ms": int(sum(ok_latencies) / len(ok_latencies)) if ok_latencies else 0,
        "relays": [
            {
                "relay": relay,
                "calls": counter["calls"],
                "ok": counter["ok"],
                "avg_latency_ms": int(latency_sum[relay] / counter["ok"]) if counter["ok"] else 0,
            }
            for relay, counter in sorted(per_relay.items(), key=lambda item: -item[1]["calls"])
        ],
    }
    filtered = [
        row for row in reversed(rows)
        if (not scene or row.get("scene") == scene) and (not failed_only or not row.get("ok"))
    ]
    return {"items": filtered[: max(1, min(limit, 500))], "total": len(filtered), "summary": summary}


def clear() -> int:
    global _line_count
    path = log_path()
    with _lock:
        if not path.exists():
            return 0
        count = sum(1 for _ in path.open(encoding="utf-8"))
        path.unlink()
        _line_count = 0
    return count
