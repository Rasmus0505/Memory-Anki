from __future__ import annotations

import logging
from datetime import UTC, datetime

from sqlalchemy.orm import Session, configure_mappers

logger = logging.getLogger(__name__)


def warm_study_core(session: Session) -> None:
    configure_mappers()  # 第一次查询要配置全部映射（约 0.1 秒）
    from .card_flow_service import _ladder
    from .quiz_flow_service import compute
    from .quiz_round_store import active_round, round_scope

    try:
        row = active_round(session, "primary")
        if row is None:
            return
        now = datetime.now(UTC)
        computed = compute(session, row, now)
        try:
            # 学习引擎：第一次要从绑定起步知识点层、折叠全部作答（几秒），放在启动预热里做掉
            from memory_anki.modules.learning_engine.public.queries import flow_payload

            flow_payload(session, list(computed.progress.question_ids), now=now)
        except Exception:  # noqa: BLE001 — 预热失败不影响启动
            logger.exception("learning engine warmup failed")
        _ladder(session, [str(u) for u in round_scope(row).get("review_unit_ids") or []], now)
    finally:
        session.rollback()
