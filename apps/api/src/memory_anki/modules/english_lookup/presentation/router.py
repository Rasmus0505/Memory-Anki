from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import Response

from memory_anki.modules.english_lookup.application.service import (
    lookup_audio,
    lookup_bing,
    lookup_collins,
    lookup_oxford,
    lookup_voice,
)
from memory_anki.modules.english_lookup.domain.errors import EnglishLookupError

router = APIRouter(tags=["english-lookup"])


def _call(fn, *args):
    try:
        return fn(*args)
    except EnglishLookupError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@router.get("/english-lookup/oxford")
def api_english_lookup_oxford(
    q: str = Query(..., min_length=1, max_length=1000, description="1–5 English words"),
):
    return _call(lookup_oxford, q)


@router.get("/english-lookup/bing")
def api_english_lookup_bing(
    q: str = Query(..., min_length=1, max_length=1000, description="1–5 English words"),
):
    return _call(lookup_bing, q)


@router.get("/english-lookup/collins")
def api_english_lookup_collins(
    q: str = Query(..., min_length=1, max_length=1000, description="1–5 English words"),
):
    return _call(lookup_collins, q)


@router.get("/english-lookup/audio")
def api_english_lookup_audio(
    url: str = Query(..., min_length=8, max_length=2000, description="HTTPS dictionary MP3 URL"),
):
    body, media_type = _call(lookup_audio, url)
    return Response(content=body, media_type=media_type, headers={"Cache-Control": "public, max-age=86400"})


@router.get("/english-lookup/voice")
def api_english_lookup_voice(
    q: str = Query(..., min_length=1, max_length=1000, description="1–5 English words"),
    accent: str = Query("us", min_length=2, max_length=8),
):
    body, media_type = _call(lookup_voice, q, accent)
    return Response(content=body, media_type=media_type, headers={"Cache-Control": "public, max-age=86400"})
