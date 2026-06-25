from __future__ import annotations

from dataclasses import dataclass, asdict
from datetime import datetime
from typing import Any


@dataclass(slots=True)
class WellnessSnapshot:
    timestamp: str
    fatigue_score: int
    posture_score: int
    eye_strain_score: int
    stress_score: int
    wellness_score: int
    notes: str


def clamp(value: float, minimum: int = 0, maximum: int = 100) -> int:
    return int(max(minimum, min(maximum, round(value))))


def score_session(
    blink_rate: int,
    eye_closure_ratio: float,
    head_angle: float,
    shoulder_balance: float,
    session_minutes: int,
    break_minutes: int,
    activity_bursts: int,
    yawn_count: int = 0,
    mouth_open_ratio: float = 0.0,
    baseline: dict[str, float] | None = None,
) -> WellnessSnapshot:
    """
    Map webcam + session metrics to 0–100 wellness risk scores.
    Higher scores = worse health indicators.
    
    Thresholds based on research:
    - Normal blink rate: 15-20 blinks/min
    - Eye closure ratio: 15-20% with eyes open
    - Head angle: ±15° normal, >±30° problematic
    - Shoulder balance: <5° normal
    - Session optimal: 25-50min work, 5min break cycle
    """
    baseline = baseline or {}
    
    # === FATIGUE SCORE (0-100) ===
    # Sensitive to low blink, high eye closure, yawns, long sessions, mouth open
    blink_deficit = max(0, 17 - blink_rate)  # Threshold: 17 blinks/min
    eye_closure_penalty = max(0.0, 25.0 - eye_closure_ratio) * 1.5  # Higher = more open (fatigue)
    yawn_penalty = yawn_count * 12  # Strong fatigue indicator
    session_fatigue = max(0, session_minutes - 20) * 0.5  # Fatigue increases after 20min
    mouth_open_penalty = mouth_open_ratio * 18  # Mouth open = fatigue/stress
    
    fatigue_score = clamp(
        blink_deficit * 3.2
        + eye_closure_penalty
        + yawn_penalty
        + session_fatigue
        + mouth_open_penalty
    )
    
    # === POSTURE SCORE (0-100) ===
    # Penalize extreme angles and sustained poor posture
    head_angle_penalty = max(0, abs(head_angle) - 12) * 2.5  # Allow ±12°, penalty after
    shoulder_balance_penalty = max(0, abs(shoulder_balance) - 3) * 1.8  # Allow ±3°, penalty after
    static_posture_penalty = max(0, session_minutes - 15) * 0.4  # Penalize long sessions without movement
    
    # Reduce posture score if user has been taking breaks
    break_recovery = min(break_minutes * 8, 20)  # Max -20 points for breaks
    
    posture_score = clamp(
        head_angle_penalty
        + shoulder_balance_penalty
        + static_posture_penalty
        - break_recovery
    )
    
    # === EYE STRAIN SCORE (0-100) ===
    # Penalize low blink, high screen time, reduced break time
    blink_deficit_eyes = max(0, 16 - blink_rate) * 2.8
    eye_closure_strain = max(0.0, 23.0 - eye_closure_ratio) * 1.3
    screen_time_penalty = max(0, session_minutes - 30) * 0.7  # Strain increases after 30min
    insufficient_breaks = max(0, 5 - break_minutes) * 8  # Penalize <5min breaks per session
    
    eye_strain_score = clamp(
        blink_deficit_eyes
        + eye_closure_strain
        + screen_time_penalty
        + insufficient_breaks
    )
    
    # === STRESS SCORE (0-100) ===
    # Based on continuous work time, break patterns, activity engagement
    continuous_work = max(0, session_minutes - break_minutes - 10)  # Penalize if little break relative to work
    insufficient_activity = max(0, 4 - activity_bursts) * 6  # User should have 4+ activity bursts
    long_session_stress = max(0, session_minutes - 45) * 0.3  # Stress increases beyond 45min
    break_quality = break_minutes if break_minutes >= 5 else break_minutes * 2  # Harsh penalty for <5min breaks
    
    stress_score = clamp(
        session_minutes * 0.3
        + continuous_work * 0.4
        + insufficient_activity
        + long_session_stress
        - min(break_quality * 3, 15)  # Max -15 for good breaks
        + yawn_count * 2  # Yawns also indicate stress
    )
    
    # === WELLNESS SCORE (0-100, higher = better) ===
    # Weighted average: fatigue (28%) + posture (24%) + eye_strain (28%) + stress (20%)
    wellness_score = clamp(
        100
        - (
            fatigue_score * 0.28
            + posture_score * 0.24
            + eye_strain_score * 0.28
            + stress_score * 0.20
        )
    )

    note = _build_note(wellness_score, fatigue_score, baseline)
    return WellnessSnapshot(
        timestamp=datetime.utcnow().isoformat(timespec='seconds') + 'Z',
        fatigue_score=fatigue_score,
        posture_score=posture_score,
        eye_strain_score=eye_strain_score,
        stress_score=stress_score,
        wellness_score=wellness_score,
        notes=note,
    )


def _build_note(wellness_score: int, fatigue_score: int, baseline: dict[str, float]) -> str:
    if baseline.get('sample_count', 0) < 10:
        return 'Baseline learning in progress (about 7 days). Patterns will become more personal.'
    avg_fatigue = baseline.get('fatigue_score', fatigue_score)
    if avg_fatigue > 0:
        delta_pct = int(((fatigue_score - avg_fatigue) / avg_fatigue) * 100)
        if delta_pct >= 20:
            return (
                f'Fatigue pattern is about {delta_pct}% above your recent baseline. '
                'If you feel unwell, consider resting.'
            )
        if delta_pct <= -15:
            return 'You are within or below your usual fatigue pattern today.'
    if wellness_score >= 80:
        return 'Pattern is stable and within your normal range.'
    if wellness_score >= 60:
        return 'You are drifting from baseline. Consider a short reset.'
    return 'Risk is elevated compared with your usual pattern. Take a restorative break.'


def compute_cognitive_load(
    app_switches_per_hour: float,
    idle_fraction: float,
    focus_streak_min: float,
) -> int:
    """Estimate cognitive load 0-100.

    Higher = more overloaded / scattered. Based on:
    - app switch frequency (rapid switching = high load)
    - idle fraction (very low idle = no mental rest = high load)
    - focus streak length (longer streak = more concentrated = lower load)
    """
    switch_load = min(100.0, (app_switches_per_hour / 30.0) * 100.0)
    rest_deficit = max(0.0, (1.0 - min(1.0, idle_fraction * 10)) * 100.0)
    focus_relief = min(100.0, (focus_streak_min / 60.0) * 100.0)
    raw = switch_load * 0.45 + rest_deficit * 0.30 - focus_relief * 0.25
    return clamp(raw)


def score_from_capture_metrics(
    metrics: dict[str, Any],
    *,
    session_minutes: int,
    break_minutes: int,
    activity_bursts: int = 0,
    baseline: dict[str, float] | None = None,
) -> dict[str, Any]:
    snapshot = score_session(
        blink_rate=int(metrics.get('blink_rate', 0)),
        eye_closure_ratio=float(metrics.get('eye_closure_ratio', 0)),
        head_angle=float(metrics.get('head_angle', 0)),
        shoulder_balance=float(metrics.get('shoulder_balance', 0)),
        session_minutes=session_minutes,
        break_minutes=break_minutes,
        activity_bursts=activity_bursts,
        yawn_count=int(metrics.get('yawn_count', 0)),
        mouth_open_ratio=float(metrics.get('mouth_open_ratio', 0)),
        baseline=baseline,
    )
    merged = {**metrics, **asdict(snapshot)}
    return merged
