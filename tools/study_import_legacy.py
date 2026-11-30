"""把当前数据库的旧表一次性导入新核心表（可重复运行，已导入的跳过）。

用法（在 apps/api 下，作用于 local-config 指向的数据库）::

    $env:PYTHONPATH="src"; python ../../tools/study_import_legacy.py

运行前会先备份数据库到同目录 ``memory_palace.before-study-import-<时间>.db``。
"""

from __future__ import annotations

import sqlite3
from datetime import UTC, datetime
from pathlib import Path


def main() -> int:
    from memory_anki.core.config import DB_PATH
    from memory_anki.infrastructure.db._tables._base import engine
    from memory_anki.infrastructure.db.migrations import run_migrations
    from memory_anki.modules.study.api import import_legacy
    from sqlalchemy.orm import Session

    db_path = Path(DB_PATH)
    stamp = datetime.now(UTC).strftime("%Y%m%d-%H%M%S")
    backup = db_path.with_name(f"{db_path.stem}.before-study-import-{stamp}.db")
    source = sqlite3.connect(str(db_path))
    target = sqlite3.connect(str(backup))
    source.backup(target)
    target.close()
    source.close()
    print(f"backup: {backup}")
    run_migrations()
    with Session(engine) as session:
        report = import_legacy(session, migrated_at=datetime.now(UTC).replace(tzinfo=None))
        session.commit()
    print(
        f"units {report.units}, history {report.history_rows}, attempts {report.attempts}, "
        f"rounds {report.rounds}, skipped {report.skipped_existing}, notes {report.notes}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
