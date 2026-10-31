"""Curated broadcaster directory and bounded YouTube video metadata resolution.

The channel directory is informational; it does not assert a live broadcast exists.
A YouTube video is only offered for embedding when oEmbed confirms that the
specific ID exists and permits embedding. Live status is UNKNOWN unless the
official YouTube Data API (optional) confirms an active livestream.
"""
from __future__ import annotations

import os
import re
import logging
from datetime import datetime, timezone
from urllib.parse import parse_qs, urlparse

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..api.auth import current_user
from ..models import User, UserRole, BroadcastPreset
from ..database import get_db

router = APIRouter(prefix="/broadcasts", tags=["broadcasts"], dependencies=[Depends(current_user)])

# Avoid HTTPX info logs of URLs containing API key query parameters.
logging.getLogger("httpx").setLevel(logging.WARNING)

# Directories point to official-looking broadcaster handles, not fixed video IDs.
# Operators must verify authenticity before relying on an external channel.
CHANNELS = [
    {"id": "dw", "name": "DW News", "region": "Europe / Global", "language": "English", "handle": "dwnews"},
    {"id": "france24", "name": "France 24 English", "region": "Europe / Global", "language": "English", "handle": "FRANCE24English"},
    {"id": "sky", "name": "Sky News", "region": "UK / Global", "language": "English", "handle": "SkyNews"},
    {"id": "aljazeera", "name": "Al Jazeera English", "region": "Middle East / Global", "language": "English", "handle": "aljazeeraenglish"},
    {"id": "euronews", "name": "Euronews", "region": "Europe", "language": "Multilingual", "handle": "euronews"},
    {"id": "reuters", "name": "Reuters", "region": "Global", "language": "English", "handle": "Reuters"},
    {"id": "nasa", "name": "NASA Live", "region": "Space / Global", "language": "English", "handle": "NASA"},
    {"id": "bbc", "name": "BBC News", "region": "UK / Global", "language": "English", "handle": "BBCNews"},
    {"id": "arte", "name": "ARTE.tv Documentary", "region": "Europe / Global", "language": "Multilingual", "handle": "artetvdocumentary"},
    {"id": "fox5ny", "name": "Fox 5 New York CCTV", "region": "New York / USA", "language": "English", "handle": "fox5newyork"},
    {"id": "un", "name": "United Nations", "region": "Global", "language": "Multilingual", "handle": "unitednations"},
    {"id": "surfline", "name": "Surfline", "region": "Coastal / Global", "language": "English", "handle": "surfline"},
    {"id": "streamtime", "name": "StreamTime Live", "region": "Global", "language": "English", "handle": "streamtimelive"},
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



class SharedPresetInput(BaseModel):
    url: str = Field(min_length=20, max_length=350)


def _shared_preset_row(row: BroadcastPreset) -> dict:
    return {
        "channel_id": row.channel_id,
        "watch_url": f"https://www.youtube.com/watch?v={row.video_id}",
        "updated_at": row.updated_at.isoformat() if row.updated_at else None,
    }


@router.get("/presets")
def list_shared_presets(session: Session = Depends(get_db)) -> dict:
    rows = session.scalars(select(BroadcastPreset).order_by(BroadcastPreset.channel_id)).all()
    return {"presets": [_shared_preset_row(row) for row in rows], "storage": "SHARED_DATABASE"}


@router.put("/presets/{channel_id}")
def save_shared_preset(
    channel_id: str, payload: SharedPresetInput,
    session: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> dict:
    if user.role != UserRole.ADMIN:
        raise HTTPException(status_code=403, detail="Only an administrator can publish shared Newsroom sources.")
    if not any(ch["id"] == channel_id for ch in CHANNELS):
        raise HTTPException(status_code=404, detail="Unknown broadcaster.")
    video_id = extract_youtube_id(payload.url)
    if not video_id:
        raise HTTPException(status_code=422, detail="A supported HTTPS YouTube video/live watch URL is required.")
    row = session.get(BroadcastPreset, channel_id)
    if row is None:
        row = BroadcastPreset(channel_id=channel_id, video_id=video_id)
        session.add(row)
    else:
        row.video_id = video_id
    row.updated_by_id = user.id
    row.updated_at = datetime.now(timezone.utc)
    session.commit()
    return {"preset": _shared_preset_row(row), "storage": "SHARED_DATABASE"}


@router.delete("/presets/{channel_id}")
def remove_shared_preset(
    channel_id: str, session: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> dict:
    if user.role != UserRole.ADMIN:
        raise HTTPException(status_code=403, detail="Only an administrator can remove shared Newsroom sources.")
    if not any(ch["id"] == channel_id for ch in CHANNELS):
        raise HTTPException(status_code=404, detail="Unknown broadcaster.")
    row = session.get(BroadcastPreset, channel_id)
    if row is not None:
        session.delete(row)
        session.commit()
    return {"channel_id": channel_id, "removed": True}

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


@router.get("/channels/{channel_key}/live")
async def discover_channel_live(
    channel_key: str,
    _user: User = Depends(current_user),
) -> dict:
    """Explicit operator click, never background polling or speculative live results.

    YouTube search.list costs 100 quota units per call. A no-result outcome
    means no currently discoverable LIVE stream, not that the channel is off air.
    """
    channel = next((entry for entry in CHANNELS if entry["id"] == channel_key), None)
    if channel is None:
        raise HTTPException(status_code=404, detail="Unknown broadcaster.")
    key = os.environ.get("YOUTUBE_DATA_API_KEY", "").strip()
    if not key:
        raise HTTPException(status_code=503, detail="YouTube Data API key not configured for this deployment.")
    checked_at = datetime.now(timezone.utc).isoformat()
    live_page_url = f"https://www.youtube.com/@{channel['handle']}/live"
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(11, connect=4), follow_redirects=False) as client:
            base = "https://www.googleapis.com/youtube/v3/"
            ch_response = await client.get(base + "channels", params={
                "part": "id", "forHandle": channel["handle"], "key": key,
            })
            if ch_response.status_code != 200:
                raise HTTPException(status_code=503, detail="YouTube channel verification unavailable. Try the broadcaster's official live page.")
            channel_rows = ch_response.json().get("items", [])
            if not channel_rows:
                return {"status": "CHANNEL_NOT_FOUND", "checked_at": checked_at, "channel": channel["name"],
                        "live_page_url": live_page_url, "broadcast": None}
            channel_id = channel_rows[0]["id"]
            # Operator-supplied video candidate, cross-checked against external
            # Sky News live directories (2026-10-11). Candidate ID is NOT
            # proof of liveness; validate via YouTube on EVERY request.
            known_candidate = "xDWQ3LkccY8" if channel_key == "sky" else None
            if known_candidate:
                candidate_response = await client.get(base + "videos", params={
                    "part": "snippet,status,liveStreamingDetails",
                    "id": known_candidate, "key": key,
                })
                if candidate_response.status_code == 200:
                    for candidate in candidate_response.json().get("items", []):
                        snippet = candidate.get("snippet") or {}
                        status = candidate.get("status") or {}
                        details = candidate.get("liveStreamingDetails") or {}
                        if (candidate.get("id") == known_candidate
                            and snippet.get("channelId") == channel_id
                            and snippet.get("liveBroadcastContent") == "live"
                            and status.get("embeddable") is True
                            and status.get("privacyStatus") == "public"
                            and details.get("actualStartTime")
                            and not details.get("actualEndTime")):
                            return {
                                "status": "LIVE_CONFIRMED",
                                "checked_at": checked_at,
                                "channel": channel["name"],
                                "live_page_url": live_page_url,
                                "discovery_method": "operator_supplied_candidate_verified",
                                "broadcast": {
                                    "video_id": known_candidate,
                                    "watch_url": f"https://www.youtube.com/watch?v={known_candidate}",
                                    "embed_url": f"https://www.youtube-nocookie.com/embed/{known_candidate}?rel=0",
                                    "title": str(snippet.get("title") or channel["name"])[:240],
                                    "publisher": str(snippet.get("channelTitle") or channel["name"])[:120],
                                    "embeddable": True,
                                    "live_state": "LIVE_CONFIRMED",
                                    "live_checked_at": checked_at,
                                    "metadata_checked_at": checked_at,
                                    "provider": "YouTube Data API v3",
                                    "disclaimer": "Source-confirmed live and embeddable at check time, but playback can still vary by region and provider settings.",
                                },
                            }
            videos_response = await client.get(base + "search", params={
                "part": "snippet", "channelId": channel_id, "eventType": "live",
                "type": "video", "maxResults": 5, "key": key,
            })
            if videos_response.status_code in (403, 429):
                raise HTTPException(status_code=429, detail="YouTube search quota or rate limit reached. Retry later or open the broadcaster's live page.")
            if videos_response.status_code != 200:
                raise HTTPException(status_code=503, detail="YouTube live search is unavailable. Open the broadcaster's live page.")
            found = videos_response.json().get("items", [])
            ids = [item.get("id", {}).get("videoId") for item in found if isinstance(item, dict)]
            ids = [item for item in ids if isinstance(item, str) and VIDEO_ID.fullmatch(item)]
            discovery_method = "channel_search"
            if not ids:
                # Channel-scoped live searches sometimes miss active livestreams.
                # Retry exactly once using broader live search, then independently
                # verify the returned channel ID against the requested broadcaster.
                discovery_method = "global_live_search_verified_channel"
                fallback = await client.get(base + "search", params={
                    "part": "snippet", "q": channel["name"] + " live",
                    "eventType": "live", "type": "video",
                    "maxResults": 25, "key": key,
                })
                if fallback.status_code in (403, 429):
                    raise HTTPException(status_code=429, detail="YouTube search quota or rate limit reached. Please try later.")
                if fallback.status_code != 200:
                    raise HTTPException(status_code=503, detail="YouTube alternate live discovery is unavailable.")
                matches = fallback.json().get("items", [])
                ids = [
                    item.get("id", {}).get("videoId")
                    for item in matches if isinstance(item, dict)
                    and item.get("snippet", {}).get("channelId") == channel_id
                ]
                ids = [item for item in ids if isinstance(item, str) and VIDEO_ID.fullmatch(item)]
            if not ids:
                return {"status": "NO_LIVE_FOUND", "checked_at": checked_at, "channel": channel["name"],
                        "live_page_url": live_page_url, "broadcast": None,
                        "discovery_method": discovery_method, "searched_sources": ["channel_search", "global_live_search_verified_channel"]}
            detail_response = await client.get(base + "videos", params={
                "part": "snippet,status,liveStreamingDetails", "id": ",".join(ids), "key": key,
            })
            if detail_response.status_code != 200:
                raise HTTPException(status_code=503, detail="YouTube broadcast confirmation unavailable. Try later.")
            items = detail_response.json().get("items", [])
            for item in items:
                snippet = item.get("snippet", {})
                status = item.get("status", {})
                details = item.get("liveStreamingDetails", {})
                # Confirm current broadcaster identity, liveness, and embed permission.
                if (snippet.get("channelId") != channel_id or
                    snippet.get("liveBroadcastContent") != "live" or
                    status.get("embeddable") is not True or
                    status.get("privacyStatus") != "public" or
                    not details.get("actualStartTime") or details.get("actualEndTime")):
                    continue
                video_id = item.get("id")
                if not isinstance(video_id, str) or not VIDEO_ID.fullmatch(video_id):
                    continue
                return {
                    "status": "LIVE_CONFIRMED", "checked_at": checked_at,
                    "discovery_method": discovery_method,
                    "channel": channel["name"], "live_page_url": live_page_url,
                    "broadcast": {
                        "video_id": video_id,
                        "watch_url": f"https://www.youtube.com/watch?v={video_id}",
                        "embed_url": f"https://www.youtube-nocookie.com/embed/{video_id}?rel=0",
                        "title": str(snippet.get("title") or channel["name"])[:240],
                        "publisher": str(snippet.get("channelTitle") or channel["name"])[:120],
                        "embeddable": True, "live_state": "LIVE_CONFIRMED",
                        "live_checked_at": checked_at, "metadata_checked_at": checked_at,
                        "provider": "YouTube Data API v3",
                        "disclaimer": "Broadcast currently marked live by YouTube; content is not independently verified and playback can still be restricted.",
                    },
                }
            return {"status": "NO_EMBEDDABLE_LIVE", "checked_at": checked_at, "channel": channel["name"], "discovery_method": discovery_method,
                    "live_page_url": live_page_url, "broadcast": None}
    except httpx.TimeoutException as exc:
        raise HTTPException(status_code=504, detail="YouTube lookup timed out. Try again or open the broadcaster's live page.") from exc
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=503, detail="YouTube service unavailable. Open the broadcaster's live page.") from exc
    except (ValueError, KeyError, IndexError, TypeError) as exc:
        raise HTTPException(status_code=503, detail="YouTube returned incomplete live-feed data. Try again later.") from exc
