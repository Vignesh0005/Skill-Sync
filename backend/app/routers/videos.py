"""
Video recommendation endpoints.

Currently powered by YouTube Data API v3 via app.ai.video_recommender.
"""

from fastapi import APIRouter, Depends, HTTPException, Query
from typing import List

from app.auth import get_current_user
from app.models import User
from app.ai.video_recommender import (
    clear_cache,
    is_youtube_enabled,
    search_videos_for_skill,
)

router = APIRouter(prefix="/api/videos", tags=["videos"])


@router.get("/status")
def video_status():
    """Quick health check for the recommender (no auth needed)."""
    return {"enabled": is_youtube_enabled()}


@router.get("/{skill_name}")
def videos_for_skill(
    skill_name: str,
    max_results: int = Query(3, ge=1, le=10),
    current_user: User = Depends(get_current_user),
) -> List[dict]:
    """Return top YouTube tutorials for a given skill."""
    if not is_youtube_enabled():
        raise HTTPException(
            status_code=503,
            detail="YouTube recommender is disabled. Set YOUTUBE_API_KEY in backend/.env.",
        )

    videos = search_videos_for_skill(skill_name, max_results=max_results)
    if not videos:
        raise HTTPException(
            status_code=502,
            detail=f"No videos returned for '{skill_name}'. Check API key / quota.",
        )
    return videos


@router.post("/cache/clear")
def clear_video_cache(current_user: User = Depends(get_current_user)):
    """Drop the in-memory video cache (force fresh YouTube calls)."""
    clear_cache()
    return {"status": "cleared"}
