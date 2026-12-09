from __future__ import annotations

import os
import shutil
import tempfile
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path


def safe_filename_part(value: object, *, fallback: str = "item") -> str:
    text = str(value or "").strip()
    safe = "".join(ch if ch.isalnum() or ch in {"-", "_"} else "-" for ch in text)
    safe = safe.strip("-_")
    return safe or fallback


def make_shared_temp_dir(*, prefix: str, dir: str | os.PathLike[str] | None = None) -> Path:
    parent = Path(dir) if dir is not None else Path(tempfile.gettempdir())
    parent.mkdir(parents=True, exist_ok=True)
    for _ in range(100):
        candidate = parent / f"{prefix}{uuid.uuid4().hex[:12]}"
        try:
            os.mkdir(candidate)
        except FileExistsError:
            continue
        return candidate
    raise FileExistsError(f"could not create a temp directory in {parent}")


@contextmanager
def shared_temp_dir(*, prefix: str, dir: str | os.PathLike[str] | None = None) -> Iterator[Path]:
    path = make_shared_temp_dir(prefix=prefix, dir=dir)
    try:
        yield path
    finally:
        shutil.rmtree(path, ignore_errors=True)
