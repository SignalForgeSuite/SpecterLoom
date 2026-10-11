"""On-demand related news discovery, not a live incident verification service."""
from __future__ import annotations

import re
from datetime import datetime, timezone
from urllib.parse import urlparse

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query

from ..api.auth import current_user
from ..models import User

router = APIRouter(prefix="/news", tags=["news"], dependencies=[Depends(current_user)])
GDELT_ENDPOINT = "https://api.gdeltproject.org/api/v2/doc/doc"
_WORD = re.compile(r"[^\w\s-]+", re.UNICODE)
_DATE = re.compile(r"^\d{14}$")


def safe_term(value: str) -> str:
    cleaned = " ".join(_WORD.sub(" ", value).split())[:90]
    if len(cleaned) < 3:
        raise ValueError("Enter a location or topic of at least three characters.")
    return cleaned


def parse_article(item: object) -> dict | None:
    if not isinstance(item, dict):
        return None
    url = item.get("url")
    title = item.get("title")
    if not isinstance(url, str) or not isinstance(title, str):
        return None
    parsed = urlparse(url)
    if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password:
        return None
    published = item.get("seendate")
    when = None
    if isinstance(published, str) and _DATE.fullmatch(published):
        try:
            when = datetime.strptime(published, "%Y%m%d%H%M%S").replace(tzinfo=timezone.utc).isoformat()
        except ValueError:
            pass
    return {
        "title": title[:320],
        "url": url,
        "publisher": str(item.get("domain") or parsed.hostname)[:100],
        "discovered_at": when,
        "language": str(item.get("language") or "UNKNOWN")[:40],
    }


@router.get("/coverage")
async def news_coverage(
    location: str = Query(min_length=3, max_length=120),
    topic: str = Query(default="weather", min_length=3, max_length=80),
    _user: User = Depends(current_user),
) -> dict:
    try:
        place = safe_term(location)
        subject = safe_term(topic)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    # Explicit submit only; quote normalized terms so user text is not a GDELT operator.
    query = f'"{place}" {subject}'
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(12.0, connect=5.0), follow_redirects=False) as client:
            response = await client.get(
                GDELT_ENDPOINT,
                params={"query": query, "mode": "artlist", "format": "json", "timespan": "7d", "sort": "datedesc", "maxrecords": "12"},
                headers={"User-Agent": "SpecterLoom/0.2 (news metadata discovery)"},
            )
            if response.status_code == 429 or "rate limit" in response.text[:300].lower() or "too many requests" in response.text[:300].lower():
                raise HTTPException(status_code=429, detail="News provider is rate limiting requests. Try again later; official alerts remain accessible.")
            if response.status_code >= 400:
                raise HTTPException(status_code=503, detail="News provider returned an upstream error. Official alerts remain accessible.")
            try:
                payload = response.json()
            except ValueError as exc:
                raise HTTPException(status_code=503, detail="News provider returned an unreadable response. Please retry later; official alerts remain accessible.") from exc
    except httpx.TimeoutException as exc:
        raise HTTPException(status_code=504, detail="News search timed out. Try again later; official alerts remain accessible.") from exc
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=503, detail="News provider could not be reached. Official alerts remain accessible.") from exc
    rows = payload.get("articles", []) if isinstance(payload, dict) else []
    articles = []
    seen = set()
    for item in rows if isinstance(rows, list) else []:
        article = parse_article(item)
        if article is not None and article["url"] not in seen:
            articles.append(article)
            seen.add(article["url"])
    return {
        "articles": articles,
        "provider": "GDELT DOC 2.0",
        "retrieved_at": datetime.now(timezone.utc).isoformat(),
        "query_location": place,
        "query_topic": subject,
        "truth_semantics": "PUBLISHED NEWS DISCOVERY · NOT LIVE EVENT VERIFICATION",
        "note": "GDELT discovery timestamps reflect indexed publication discovery, not independently verified event time.",
    }
