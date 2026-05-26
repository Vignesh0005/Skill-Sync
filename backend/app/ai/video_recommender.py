"""
YouTube Data API v3 powered video recommender.

For a given skill, hits `youtube/v3/search` for the top relevant tutorials,
then `youtube/v3/videos` once to fetch durations, and returns the results in
the same shape as the rest of the learning-path resources:

    {
        "title": str,
        "type": "video",
        "url":   "https://www.youtube.com/watch?v=<id>",
        "estimated_hours": float,
    }

Results are cached in-memory (per skill + max_results) so generating learning
paths repeatedly doesn't burn YouTube quota. Quota cost per fresh lookup:
search.list = 100 units + videos.list = 1 unit. With a 10k/day free quota
that's ~100 unique skill lookups per day, and the cache makes repeated
generations free.

If `YOUTUBE_API_KEY` is not set, the recommender silently returns [], so the
rest of the pipeline keeps working with the static `LEARNING_RESOURCES`.
"""

from __future__ import annotations

import json
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Dict, List, Optional, Tuple

_VIDEO_CACHE: Dict[str, Tuple[float, List[Dict]]] = {}
_DEFAULT_TTL_SECONDS = 12 * 60 * 60  # 12 hours


def is_youtube_enabled() -> bool:
    """Whether the YouTube recommender should be used."""
    return bool((os.getenv("YOUTUBE_API_KEY") or "").strip())


def _cache_ttl() -> int:
    try:
        return max(60, int(os.getenv("YOUTUBE_CACHE_TTL_SECONDS", "")))
    except (TypeError, ValueError):
        return _DEFAULT_TTL_SECONDS


def _http_get_json(url: str, timeout: int = 15) -> dict:
    req = urllib.request.Request(url, headers={"Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            body = resp.read().decode("utf-8")
    except urllib.error.HTTPError as exc:
        try:
            err_body = exc.read().decode("utf-8")
        except Exception:
            err_body = ""
        raise RuntimeError(
            f"HTTP {exc.code} from YouTube API: {err_body[:500]}"
        ) from exc
    return json.loads(body)


_DURATION_RE = re.compile(
    r"PT(?:(?P<h>\d+)H)?(?:(?P<m>\d+)M)?(?:(?P<s>\d+)S)?"
)


def _parse_iso8601_duration(duration: str) -> int:
    """Convert YouTube's ISO-8601 duration (e.g. 'PT1H2M30S') to seconds."""
    if not duration:
        return 0
    match = _DURATION_RE.match(duration)
    if not match:
        return 0
    h = int(match.group("h") or 0)
    m = int(match.group("m") or 0)
    s = int(match.group("s") or 0)
    return h * 3600 + m * 60 + s


def _estimate_hours_from_seconds(seconds: Optional[int]) -> float:
    if not seconds or seconds <= 0:
        return 0.5
    return max(0.05, round(seconds / 3600.0, 2))


def _build_query(skill_name: str) -> str:
    base = skill_name.strip()
    return f"{base} tutorial" if base else "programming tutorial"


def search_videos_for_skill(
    skill_name: str,
    max_results: int = 3,
) -> List[Dict]:
    """
    Return up to `max_results` YouTube videos for `skill_name`.

    Returns [] if the API key is missing or the request fails, so callers can
    safely concat the result with the static resource list.
    """
    if not is_youtube_enabled() or not skill_name:
        return []

    max_results = max(1, min(10, int(max_results or 3)))
    cache_key = f"{skill_name.lower().strip()}::{max_results}"
    now = time.time()

    cached = _VIDEO_CACHE.get(cache_key)
    if cached and (now - cached[0]) < _cache_ttl():
        return cached[1]

    api_key = (os.getenv("YOUTUBE_API_KEY") or "").strip()

    search_params = {
        "part": "snippet",
        "q": _build_query(skill_name),
        "type": "video",
        "order": "relevance",
        "maxResults": str(max_results),
        "safeSearch": "strict",
        "videoEmbeddable": "true",
        "relevanceLanguage": "en",
        "key": api_key,
    }
    search_url = (
        "https://www.googleapis.com/youtube/v3/search?"
        + urllib.parse.urlencode(search_params)
    )

    try:
        search_data = _http_get_json(search_url)
    except (urllib.error.URLError, RuntimeError, TimeoutError) as exc:
        print(f"[video_recommender] search.list failed for '{skill_name}': {exc}")
        return []

    items = search_data.get("items") or []
    snippets: Dict[str, dict] = {}
    video_ids: List[str] = []
    for item in items:
        vid_id = (item.get("id") or {}).get("videoId")
        if not vid_id:
            continue
        video_ids.append(vid_id)
        snippets[vid_id] = item.get("snippet") or {}

    if not video_ids:
        _VIDEO_CACHE[cache_key] = (now, [])
        return []

    # One extra cheap call to grab durations so estimated_hours is accurate.
    durations: Dict[str, int] = {}
    try:
        videos_params = {
            "part": "contentDetails",
            "id": ",".join(video_ids),
            "key": api_key,
        }
        videos_url = (
            "https://www.googleapis.com/youtube/v3/videos?"
            + urllib.parse.urlencode(videos_params)
        )
        videos_data = _http_get_json(videos_url)
        for item in videos_data.get("items") or []:
            vid_id = item.get("id")
            duration_iso = (item.get("contentDetails") or {}).get("duration", "")
            if vid_id:
                durations[vid_id] = _parse_iso8601_duration(duration_iso)
    except (urllib.error.URLError, RuntimeError, TimeoutError) as exc:
        # Non-fatal: we still have titles/urls without precise duration.
        print(f"[video_recommender] videos.list failed: {exc}")

    results: List[Dict] = []
    for vid_id in video_ids:
        snippet = snippets.get(vid_id, {})
        raw_title = (snippet.get("title") or "").strip() or "YouTube Tutorial"
        channel = (snippet.get("channelTitle") or "").strip()
        title = f"{raw_title} - {channel}" if channel else raw_title

        results.append(
            {
                "title": title[:160],
                "type": "video",
                "url": f"https://www.youtube.com/watch?v={vid_id}",
                "estimated_hours": _estimate_hours_from_seconds(durations.get(vid_id)),
            }
        )

    _VIDEO_CACHE[cache_key] = (now, results)
    return results


def clear_cache() -> None:
    """Drop the in-memory video cache (useful from a regenerate endpoint)."""
    _VIDEO_CACHE.clear()
