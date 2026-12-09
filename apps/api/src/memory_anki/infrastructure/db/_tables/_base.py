from __future__ import annotations

import logging
import sqlite3
import time

from sqlalchemy import create_engine, event
from sqlalchemy.orm import DeclarativeBase, Session

from memory_anki.core.config import DATABASE_URL, ensure_runtime_dirs
from memory_anki.core.usb_courier import note_db_write
from memory_anki.infrastructure.db.diagnostics import (
    finish_connection_timer,
    install_query_diagnostics,
    start_connection_timer,
)
from memory_anki.infrastructure.db.migrations import run_migrations

logger = logging.getLogger(__name__)

SQLITE_LOCK_WAIT_SECONDS = 10

DB_POOL_TIMEOUT_SECONDS = 5

DB_POOL_SIZE = 10
DB_MAX_OVERFLOW = 20

# pool_pre_ping is unnecessary for a local file DB.
engine = create_engine(
    DATABASE_URL,
    connect_args={"check_same_thread": False, "timeout": SQLITE_LOCK_WAIT_SECONDS},
    pool_size=DB_POOL_SIZE,
    max_overflow=DB_MAX_OVERFLOW,
    pool_timeout=DB_POOL_TIMEOUT_SECONDS,
    pool_pre_ping=False,
)


@event.listens_for(engine, "do_connect")
def _ensure_dirs_before_connect(_dialect, _conn_rec, _cargs, _cparams) -> None:
    start_connection_timer(_conn_rec)
    ensure_runtime_dirs()


@event.listens_for(engine, "connect")
def _configure_sqlite_pragmas(dbapi_connection, _connection_record) -> None:
    if not isinstance(dbapi_connection, sqlite3.Connection):
        return
    cursor = dbapi_connection.cursor()
    try:
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.execute(f"PRAGMA busy_timeout={SQLITE_LOCK_WAIT_SECONDS * 1000}")
        cursor.execute("PRAGMA synchronous=FULL")
        cursor.execute("PRAGMA journal_mode=WAL")
        # ~64MB page cache reduces USB random reads for hot indexes.
        cursor.execute("PRAGMA cache_size=-64000")
        cursor.execute("PRAGMA temp_store=MEMORY")
        cursor.execute("PRAGMA mmap_size=268435456")
    finally:
        cursor.close()
        finish_connection_timer(_connection_record)


install_query_diagnostics(engine)

_WRITE_VERBS = ("INSERT", "UPDATE", "DELETE", "REPLACE")


@event.listens_for(engine, "after_cursor_execute")
def _note_real_writes(_conn, cursor, statement, _parameters, _context, _executemany) -> None:
    # Feeds the USB courier: a request only counts as "new study data" when it
    # actually changed rows (core/usb_courier.py).
    if statement.lstrip()[:7].upper().startswith(_WRITE_VERBS) and getattr(cursor, "rowcount", 0) != 0:
        note_db_write()


OPEN_WRITE_TRANSACTION_WARN_SECONDS = 3.0

_WRITE_TXN_STARTED = "_write_txn_started_at"
_WRITE_TXN_ORIGIN = "_write_txn_origin"
_WRITE_TXN_ATTEMPTED = "_write_txn_attempted"
_WRITE_TXN_FLUSHED = "_write_txn_flushed"


def _describe_opening_frame() -> str:
    import sysconfig
    import traceback

    stdlib = (sysconfig.get_paths().get("stdlib") or "").replace("\\", "/")
    for frame in reversed(traceback.extract_stack()):
        filename = frame.filename.replace("\\", "/")
        if "site-packages" in filename or "/memory_anki/infrastructure/db/" in filename:
            continue
        if stdlib and filename.startswith(stdlib):
            continue
        if filename.startswith("<"):
            continue
        if "/memory_anki/" in filename:
            return f"{filename.rsplit('/src/', 1)[-1]}:{frame.lineno} in {frame.name}"
        return f"{filename.rsplit('/', 2)[-2]}/{filename.rsplit('/', 1)[-1]}:{frame.lineno} in {frame.name}"
    return "unknown (no application frame)"


@event.listens_for(Session, "before_flush")
def _record_write_transaction_origin(session: Session, _flush_context, _instances) -> None:
    if not (session.new or session.dirty or session.deleted):
        # Nothing staged: this flush emits no DML and takes no write lock.
        return
    now = time.perf_counter()
    if session.info.get(_WRITE_TXN_ATTEMPTED) is None:
        session.info[_WRITE_TXN_ATTEMPTED] = now
    if session.info.get(_WRITE_TXN_ORIGIN) is None:
        session.info[_WRITE_TXN_ORIGIN] = _describe_opening_frame()


@event.listens_for(Session, "after_flush")
def _mark_write_lock_acquired(session: Session, _flush_context) -> None:
    if session.info.get(_WRITE_TXN_ATTEMPTED) is None:
        return
    session.info.setdefault(_WRITE_TXN_STARTED, time.perf_counter())
    session.info[_WRITE_TXN_FLUSHED] = True


@event.listens_for(Session, "after_transaction_end")
def _report_slow_write_transaction(session: Session, transaction) -> None:
    if getattr(transaction, "parent", None) is not None:
        return
    attempted_at = session.info.pop(_WRITE_TXN_ATTEMPTED, None)
    held_from = session.info.pop(_WRITE_TXN_STARTED, None)
    flushed = session.info.pop(_WRITE_TXN_FLUSHED, None)
    origin = session.info.pop(_WRITE_TXN_ORIGIN, None)
    if attempted_at is None:
        return

    emitted_at = time.perf_counter()
    if held_from is not None:
        held = emitted_at - held_from
        waited = held_from - attempted_at
    else:
        # Never got the lock: this transaction is a victim, not a holder.
        held = 0.0
        waited = emitted_at - attempted_at

    if held < OPEN_WRITE_TRANSACTION_WARN_SECONDS:
        if waited >= OPEN_WRITE_TRANSACTION_WARN_SECONDS and not flushed:
            # Blocked on the write lock for a long time and never got it. This is
            # the signature the previous version mislabelled as the cause.
            logger.warning(
                "blocked %.2fs WITHOUT ever acquiring the write lock at %s "
                "(another connection held it; this call site is a victim, not the holder)",
                waited,
                origin or "unknown",
            )
        return

    logger.warning(
        "write transaction HELD %.2fs (after waiting %.2fs for the lock) opened at %s "
        "(SQLite allows one writer; other writers block for busy_timeout then fail)",
        held,
        waited,
        origin or "unknown",
    )


class Base(DeclarativeBase):
    pass


def init_db() -> None:
    run_migrations()


def get_session() -> Session:
    return Session(engine)
