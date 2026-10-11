"""Curated broadcaster directory and bounded YouTube video metadata resolution.

The channel directory is informational; it does not assert a live broadcast exists.
A YouTube video is only offered for embedding when oEmbed confirms that the
specific ID exists and permits embedding. Live status is UNKNOWN unless the
official YouTube Data API (optional) confirms an active livestream.
"""
from __future__ import annotations

import os
import re
from datetime import datetime, timezone
from urllib.parse import parse_qs, urlparse

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query

from ..api.auth import current_user
from ..models import User

router = APIRouter(prefix="/broadcasts", tags=["broadcasts"], dependencies=[Depends(current_user)])

# Directories point to official-looking broadcaster handles, not fixed video IDs.
# Operators must verify authenticity before relying on an external channel.
CHANNELS = [
    {"id": "dw", "name": "DW News", "region": "Europe / Global", "language": "English", "handle": "dwnews"},
    {"id": "france24", "name": "France 24 English", "region": "Europe / Global", "language": "English", "handle": "FRANCE24English"},
    {"id": "sky", "name": "Sky News", "region": "UK / Global", "language": "English", "handle": "SkyNews"},
    {"id": "aljazeera", "name": "Al Jazeera English", "region": "Middle East / Global", "language": "English", "handle": "aljazeeraenglish"},
    {"id": "euronews", "name": "Euronews", "region": "Europe", "language": "Multilingual", "handle": "euronews"},
    {"id": "reuters", "name": "Reuters", "region": "Global", "language": "English", "handle": "Reuters"},
]
VIDEO_ID = re.compile(r"^[A-Za-z0-9_-]{11}$")


def extract_youtube_id(raw: str) -> str | None:
    value = raw.strip()
    parsed = urlparse(value)
    if parsed.scheme != "https" or parsed.username or parsed.password or parsed.port not in (None, 443):
        return None
    hostname = (parsed.hostname or "").lower()
    if hostname == "youtu.be":
        candidate = parsed.path.strip("/").split("/")[0]
    elif hostname in ("www.youtube.com", "youtube.com", "m.youtube.com", "www.youtube-nocookie.com", "youtube-nocookie.com"):
        if parsed.path == "/watch":
            candidate = parse_qs(parsed.query).get("v", [""])[0]
        elif parsed.path.startswith(("/live/", "/embed/", "/shorts/")):
            candidate = parsed.path.strip("/").split("/")[1]
        else:
            return None
    else:
        return None
    return candidate if VIDEO_ID.fullmatch(candidate) else None


@router.get("/channels")
def channels(_user: User = Depends(current_user)) -> dict:
    return {
        "channels": [
            {**{key: ch[key] for key in ("id", "name", "region", "language")},
             "channel_url": f"https://www.youtube.com/@{ch['handle']}",
             "live_page_url": f"https://www.youtube.com/@{ch['handle']}/live",
             "broadcast_state": "NOT_CHECKED"}
            for ch in CHANNELS
        ],
        "note": "Directory links are broadcaster entry points; no active broadcast is asserted.",
    }


@router.get("/resolve")
async def resolve_video(
    url: str = Query(min_length=20, max_length=350),
    _user: User = Depends(current_user),
) -> dict:
    video_id = extract_youtube_id(url)
    if not video_id:
        raise HTTPException(status_code=422, detail="Enter a valid HTTPS YouTube video or live watch URL, not a channel page.")
    watch_url = f"https://www.youtube.com/watch?v={video_id}"
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(8, connect=4), follow_redirects=False) as client:
            response = await client.get(
                "https://www.youtube.com/oembed",
                params={"url": watch_url, "format": "json"},
                headers={"User-Agent": "SpecterLoom/0.2"},
            )
            if response.status_code in (401, 403, 404):
                raise HTTPException(status_code=422, detail="YouTube did not confirm this video as embeddable. Open it on YouTube instead.")
            response.raise_for_status()
            payload = response.json()
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=503, detail="YouTube verification is temporarily unavailable. Open the channel's official live page instead.") from exc
    except ValueError as exc:
        raise HTTPException(status_code=503, detail="YouTube returned unreadable metadata. Try again later.") from exc
    if not isinstance(payload, dict) or not isinstance(payload.get("title"), str):
        raise HTTPException(status_code=503, detail="YouTube video metadata is incomplete.")

    # An oEmbed response is NOT proof of liveness; never label this LIVE
    # without a response from the official Data API.
    state = "UNKNOWN"
    checked = None
    api_key = os.environ.get("YOUTUBE_DATA_API_KEY", "").strip()
    if api_key:
        try:
            async with httpx.AsyncClient(timeout=httpx.Timeout(7, connect=3)) as client:
                status = await client.get("https://www.googleapis.com/youtube/v3/videos", params={
                    "part": "snippet,liveStreamingDetails", "id": video_id, "key": api_key,
                })
                if status.status_code == 200:
                    items = status.json().get("items", [])
                    if isinstance(items, list) and items:
                        snippet = items[0].get("snippet", {})
                        if snippet.get("liveBroadcastContent") == "live":
                            state = "LIVE_CONFIRMED"
                        elif snippet.get("liveBroadcastContent") == "upcoming":
                            state = "UPCOMING"
                        else:
                            state = "NOT_LIVE"
                        checked = datetime.now(timezone.utc).isoformat()
        except (httpx.HTTPError, ValueError, TypeError, AttributeError):
            pass
    return {
        "video_id": video_id,
        "watch_url": watch_url,
        "embed_url": f"https://www.youtube-nocookie.com/embed/{video_id}?rel=0",
        "title": str(payload.get("title", ""))[:240],
        "publisher": str(payload.get("author_name", "Unknown channel"))[:120],
        "embeddable": True,
        "live_state": state,
        "live_checked_at": checked,
        "metadata_checked_at": datetime.now(timezone.utc).isoformat(),
        "provider": "YouTube oEmbed" + (" + Data API" if checked else ""),
        "disclaimer": "Embeddable metadata alone does not confirm that a broadcast is live or independently verified.",
    }
