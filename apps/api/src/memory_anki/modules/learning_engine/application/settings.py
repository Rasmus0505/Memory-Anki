"""引擎设置（config 表 ``adaptive.settings``，一个 JSON）。"""

from __future__ import annotations

import json
from dataclasses import asdict, fields
from typing import Any

from sqlalchemy.orm import Session

from memory_anki.core.time import utc_now_naive
from memory_anki.infrastructure.db._tables.misc import Config
from memory_anki.modules.study_engine.adaptive.predict import PredictParams

KEY = "adaptive.settings"

DEFAULTS: dict[str, Any] = {
    # shadow：后台计算、不决定出题顺序；adaptive：新引擎接管刷题流排期（须回放四道门槛全过）
    "mode": "shadow",
    # 每日 AI 花费上限（元）与单价（元 / 百万 token）；任一为空则只记账不设限
    "daily_budget_yuan": None,
    "price_per_mtok": None,
    # 两档模型线路（provider_id / key_id / model）；为空用 AI 设置里的默认线路
    "route_strong": None,
    "route_cheap": None,
    # 刷题中的教练干预（一轮最多一次）
    "coach_intervention": True,
    # 科普卡作为知识点进入刷题流
    "science_cards": True,
    # 预测参数（回放拟合后写入）
    "params": None,
}


def read(session: Session) -> dict[str, Any]:
    row = session.query(Config).filter(Config.key == KEY).first()
    stored: dict[str, Any] = {}
    if row is not None and row.value:
        try:
            value = json.loads(row.value)
            stored = value if isinstance(value, dict) else {}
        except (TypeError, ValueError):
            stored = {}
    return {**DEFAULTS, **{k: v for k, v in stored.items() if k in DEFAULTS}}


def write(session: Session, patch: dict[str, Any], *, commit: bool = True) -> dict[str, Any]:
    current = read(session)
    for key, value in patch.items():
        if key not in DEFAULTS:
            continue
        current[key] = value
    if current["mode"] not in ("shadow", "adaptive"):
        current["mode"] = "shadow"
    row = session.query(Config).filter(Config.key == KEY).first()
    payload = json.dumps(current, ensure_ascii=False)
    if row is None:
        session.add(Config(key=KEY, value=payload))
    else:
        row.value = payload
        row.updated_at = utc_now_naive()
    if commit:
        session.commit()
    return current


def predict_params(settings: dict[str, Any]) -> PredictParams:
    raw = settings.get("params")
    if not isinstance(raw, dict):
        return PredictParams()
    known = {f.name for f in fields(PredictParams)}
    try:
        return PredictParams(**{k: float(v) for k, v in raw.items() if k in known})
    except (TypeError, ValueError):
        return PredictParams()


def params_dict(params: PredictParams) -> dict[str, float]:
    return asdict(params)


__all__ = ["DEFAULTS", "KEY", "params_dict", "predict_params", "read", "write"]
