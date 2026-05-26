"""
AI-powered MCQ question generator.

Uses Gemini or OpenAI to produce questions for a given skill. Questions are
returned in the same schema the rest of the pipeline expects:

    {
        "skill_name": str,
        "question_text": str,
        "options": List[str],
        "correct_answer": int,   # index into options
        "difficulty": int,       # 1..5
        "explanation": str,
    }

If the LLM call fails or is disabled, the caller is expected to fall back to
the seeded DB questions, so all existing flows continue to work.
"""

from __future__ import annotations

import json
import os
import re
import urllib.error
import urllib.request
from typing import List, Optional

_ALLOWED_PROVIDERS = {"gemini", "openai"}


def is_ai_questions_enabled() -> bool:
    """Whether the AI question generator should be used."""
    flag = (os.getenv("USE_AI_QUESTIONS") or "false").strip().lower()
    if flag not in {"true", "1", "yes"}:
        return False

    provider = (os.getenv("AI_PROVIDER") or "gemini").strip().lower()
    if provider == "gemini":
        return bool(os.getenv("GEMINI_API_KEY"))
    if provider == "openai":
        return bool(os.getenv("OPENAI_API_KEY"))
    return False


def _build_prompt(skill_name: str, num_questions: int) -> str:
    return (
        f"Generate {num_questions} multiple-choice questions for the skill "
        f'"{skill_name}". Return ONLY a JSON array (no prose, no markdown fences) '
        "where each item has exactly these keys:\n"
        '- "question_text": string\n'
        '- "options": array of 4 short strings\n'
        '- "correct_answer": integer index (0-3) of the correct option\n'
        '- "difficulty": integer from 1 (easy) to 5 (hard)\n'
        '- "explanation": short string explaining why the correct option is right\n'
        "Mix easy, medium and hard questions. Make them practical and unambiguous. "
        "Do not number the questions. Output must be valid JSON."
    )


def _extract_json_array(text: str) -> Optional[list]:
    """Pull the first JSON array out of an LLM response, tolerant of fences/prose."""
    if not text:
        return None

    text = text.strip()

    # Strip ```json fences if present
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?", "", text, flags=re.IGNORECASE).strip()
        text = re.sub(r"```$", "", text).strip()

    # Try direct parse first
    try:
        parsed = json.loads(text)
        if isinstance(parsed, list):
            return parsed
    except json.JSONDecodeError:
        pass

    # Fallback: find first [...] block
    match = re.search(r"\[.*\]", text, flags=re.DOTALL)
    if match:
        try:
            parsed = json.loads(match.group(0))
            if isinstance(parsed, list):
                return parsed
        except json.JSONDecodeError:
            return None
    return None


def _http_post_json(url: str, payload: dict, headers: dict, timeout: int = 30) -> dict:
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(url, data=data, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            body = resp.read().decode("utf-8")
    except urllib.error.HTTPError as exc:
        try:
            err_body = exc.read().decode("utf-8")
        except Exception:
            err_body = ""
        raise RuntimeError(
            f"HTTP {exc.code} from LLM provider: {err_body[:500]}"
        ) from exc
    return json.loads(body)


def _call_gemini(prompt: str) -> str:
    api_key = os.getenv("GEMINI_API_KEY")
    if not api_key:
        raise RuntimeError("GEMINI_API_KEY is not set")

    model = os.getenv("GEMINI_MODEL", "gemini-1.5-flash")
    url = (
        f"https://generativelanguage.googleapis.com/v1beta/models/"
        f"{model}:generateContent?key={api_key}"
    )

    payload = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {
            "temperature": 0.7,
            "responseMimeType": "application/json",
        },
    }
    headers = {"Content-Type": "application/json"}

    data = _http_post_json(url, payload, headers)

    try:
        return data["candidates"][0]["content"]["parts"][0]["text"]
    except (KeyError, IndexError, TypeError) as exc:
        raise RuntimeError(f"Unexpected Gemini response: {data}") from exc


def _call_openai(prompt: str) -> str:
    api_key = os.getenv("OPENAI_API_KEY")
    if not api_key:
        raise RuntimeError("OPENAI_API_KEY is not set")

    model = os.getenv("OPENAI_MODEL", "gpt-4o-mini")
    url = "https://api.openai.com/v1/chat/completions"

    payload = {
        "model": model,
        "messages": [
            {
                "role": "system",
                "content": (
                    "You are an assessment author. Output strictly valid JSON arrays of MCQ items."
                ),
            },
            {"role": "user", "content": prompt},
        ],
        "temperature": 0.7,
        "response_format": {"type": "json_object"},
    }
    headers = {
        "Content-Type": "application/json",
        "Authorization": f"Bearer {api_key}",
    }

    data = _http_post_json(url, payload, headers)

    try:
        content = data["choices"][0]["message"]["content"]
    except (KeyError, IndexError, TypeError) as exc:
        raise RuntimeError(f"Unexpected OpenAI response: {data}") from exc

    # OpenAI in JSON mode returns an object; if it wrapped the array, unwrap it.
    try:
        parsed = json.loads(content)
        if isinstance(parsed, dict):
            for value in parsed.values():
                if isinstance(value, list):
                    return json.dumps(value)
        return content
    except json.JSONDecodeError:
        return content


def _normalize_questions(raw_items: list, skill_name: str) -> List[dict]:
    """Coerce the raw LLM items into the strict shape we store in the DB."""
    cleaned: List[dict] = []

    for item in raw_items:
        if not isinstance(item, dict):
            continue

        question_text = (item.get("question_text") or item.get("question") or "").strip()
        options = item.get("options")
        correct = item.get("correct_answer")
        difficulty = item.get("difficulty", 3)
        explanation = (item.get("explanation") or "").strip()

        if not question_text or not isinstance(options, list) or len(options) < 2:
            continue

        # Coerce option strings.
        options = [str(o).strip() for o in options if str(o).strip()]
        if len(options) < 2:
            continue

        # Some models return letters like "A". Normalize.
        if isinstance(correct, str):
            stripped = correct.strip().upper()
            if stripped in {"A", "B", "C", "D", "E"}:
                correct = ord(stripped) - ord("A")
            else:
                try:
                    correct = int(stripped)
                except ValueError:
                    correct = None

        if not isinstance(correct, int) or correct < 0 or correct >= len(options):
            continue

        try:
            difficulty = max(1, min(5, int(difficulty)))
        except (TypeError, ValueError):
            difficulty = 3

        cleaned.append(
            {
                "skill_name": skill_name,
                "question_text": question_text,
                "options": options,
                "correct_answer": correct,
                "difficulty": difficulty,
                "explanation": explanation,
            }
        )

    return cleaned


def generate_questions_for_skill(skill_name: str, num_questions: int = 8) -> List[dict]:
    """
    Generate a fresh batch of MCQ questions for `skill_name` using the configured
    LLM provider. Returns an empty list if generation fails or is disabled.
    """
    if not is_ai_questions_enabled():
        return []

    provider = (os.getenv("AI_PROVIDER") or "gemini").strip().lower()
    if provider not in _ALLOWED_PROVIDERS:
        return []

    prompt = _build_prompt(skill_name, num_questions)

    try:
        if provider == "gemini":
            raw_text = _call_gemini(prompt)
        else:
            raw_text = _call_openai(prompt)
    except (urllib.error.URLError, RuntimeError, TimeoutError) as exc:
        print(f"[question_generator] LLM call failed for '{skill_name}': {exc}")
        return []

    items = _extract_json_array(raw_text)
    if not items:
        print(f"[question_generator] Could not parse JSON from LLM output for '{skill_name}'.")
        return []

    return _normalize_questions(items, skill_name)
