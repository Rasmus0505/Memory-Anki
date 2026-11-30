"""启动预热：把刷题流 / 刷卡第一次打开要付的冷启动成本挪到启动时。

只读：有进行中的轮次才算一遍，最后回滚，不写任何东西。
"""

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
        compute(session, row, now)
        _ladder(session, [str(u) for u in round_scope(row).get("review_unit_ids") or []], now)
    finally:
        session.rollback()
