from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from app.database import get_db
from app.models import User, Assessment, MCQQuestion
from app.schemas import MCQQuestionResponse, AssessmentSubmission, AssessmentResult
from app.auth import get_current_user
from app.ai.skill_evaluator import calculate_skill_score, classify_skill_level, generate_assessment_breakdown
from app.ai.gap_analyzer import get_career_requirements
from app.ai.question_generator import (
    generate_questions_for_skill,
    is_ai_questions_enabled,
)

router = APIRouter(prefix="/api/assessment", tags=["assessment"])


def _ensure_questions_for_skill(skill_name: str, db: Session) -> list[MCQQuestion]:
    """
    Return the MCQ questions for a skill, generating them via the configured LLM
    provider on the first request when AI generation is enabled. Generated
    questions are persisted so all downstream flows (scoring, gap analysis,
    learning path) continue to work unchanged.
    """
    questions = db.query(MCQQuestion).filter(MCQQuestion.skill_name == skill_name).all()
    if questions or not is_ai_questions_enabled():
        return questions

    generated = generate_questions_for_skill(skill_name)
    if not generated:
        return []

    for q in generated:
        db.add(MCQQuestion(**q))
    db.commit()

    return (
        db.query(MCQQuestion).filter(MCQQuestion.skill_name == skill_name).all()
    )


@router.get("/questions/{skill_name}", response_model=list[MCQQuestionResponse])
def get_questions(skill_name: str, db: Session = Depends(get_db)):
    """Get MCQ questions for a skill."""
    questions = _ensure_questions_for_skill(skill_name, db)

    if not questions:
        raise HTTPException(status_code=404, detail="No questions found for this skill")
    
    result = []
    for q in questions:
        options = []
        for idx, option_text in enumerate(q.options):
            options.append({"id": idx, "text": option_text})
        
        result.append(MCQQuestionResponse(
            id=q.id,
            skill_name=q.skill_name,
            question_text=q.question_text,
            options=options,
            difficulty=q.difficulty
        ))
    
    return result

@router.post("/submit", response_model=AssessmentResult)
def submit_assessment(
    submission: AssessmentSubmission,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Submit assessment answers and get results."""
    # Get questions (auto-generates on first request when AI mode is enabled)
    questions = _ensure_questions_for_skill(submission.skill_name, db)

    if not questions:
        raise HTTPException(status_code=404, detail="No questions found for this skill")
    
    # Prepare questions data
    questions_data = []
    for q in questions:
        questions_data.append({
            "id": q.id,
            "correct_answer": q.correct_answer,
            "difficulty": q.difficulty
        })
    
    # Calculate score
    score = calculate_skill_score(questions_data, submission.answers)
    level = classify_skill_level(score)
    
    # Generate breakdown
    breakdown = generate_assessment_breakdown(questions_data, submission.answers, score)
    
    # Save assessment
    assessment = Assessment(
        user_id=current_user.id,
        skill_name=submission.skill_name,
        score=score,
        level=level,
        answers=submission.answers
    )
    db.add(assessment)
    db.commit()
    
    return AssessmentResult(
        skill_name=submission.skill_name,
        score=score,
        level=level,
        breakdown=breakdown
    )

@router.post("/regenerate/{skill_name}", response_model=list[MCQQuestionResponse])
def regenerate_questions(
    skill_name: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """
    Force a fresh AI-generated question bank for `skill_name`. Existing rows
    for the skill are replaced. Requires `USE_AI_QUESTIONS=true` and a valid
    provider API key.
    """
    if not is_ai_questions_enabled():
        raise HTTPException(
            status_code=400,
            detail="AI question generation is disabled. Set USE_AI_QUESTIONS=true and a provider API key.",
        )

    generated = generate_questions_for_skill(skill_name)
    if not generated:
        raise HTTPException(status_code=502, detail="LLM failed to produce questions.")

    db.query(MCQQuestion).filter(MCQQuestion.skill_name == skill_name).delete()
    for q in generated:
        db.add(MCQQuestion(**q))
    db.commit()

    questions = (
        db.query(MCQQuestion).filter(MCQQuestion.skill_name == skill_name).all()
    )

    result = []
    for q in questions:
        options = [{"id": idx, "text": text} for idx, text in enumerate(q.options)]
        result.append(
            MCQQuestionResponse(
                id=q.id,
                skill_name=q.skill_name,
                question_text=q.question_text,
                options=options,
                difficulty=q.difficulty,
            )
        )
    return result


@router.get("/skills")
def get_available_skills(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Get list of available skills for assessment, filtered by career goal."""
    seeded_skills = {
        s[0] for s in db.query(MCQQuestion.skill_name).distinct().all()
    }

    # When AI generation is enabled, also include skills required by the career
    # goal even if they aren't seeded yet — `_ensure_questions_for_skill` will
    # generate questions on first click.
    if current_user.career_goal:
        career_requirements = get_career_requirements(current_user.career_goal)
        required_skills = list(career_requirements.keys())

        if is_ai_questions_enabled():
            ordered = list(dict.fromkeys(required_skills))
            return ordered

        return [skill for skill in required_skills if skill in seeded_skills]

    return sorted(seeded_skills)

