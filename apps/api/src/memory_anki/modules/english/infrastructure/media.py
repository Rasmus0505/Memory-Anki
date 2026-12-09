from __future__ import annotations

from pathlib import Path

import av


def probe_media_duration_seconds(video_path: Path) -> int:
    try:
        container = av.open(str(video_path))
    except Exception:
        return 0
    try:
        if container.duration:
            return max(0, int(round(float(container.duration) / float(av.time_base))))
        video_stream = next(
            (stream for stream in container.streams if stream.type == "video"), None
        )
        if (
            video_stream is not None
            and video_stream.duration is not None
            and video_stream.time_base is not None
        ):
            return max(0, int(round(float(video_stream.duration * video_stream.time_base))))
        return 0
    finally:
        container.close()
