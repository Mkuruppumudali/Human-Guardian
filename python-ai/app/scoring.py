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
    """Map webcam + session metrics to 0–100 risk scores (higher = worse for strain scores)."""
    baseline = baseline or {}
    low_blink = max(0, 18 - blink_rate)
    eye_open_penalty = max(0.0, 22.0 - eye_closure_ratio) * 1.2

    fatigue_score = clamp(
        low_blink * 2.5
        + eye_open_penalty
        + yawn_count * 8
        + session_minutes * 0.35
        + mouth_open_ratio * 0.15
    )
    posture_score = clamp(
        abs(head_angle) * 1.4
        + abs(shoulder_balance) * 0.9
        + max(0, session_minutes - break_minutes) * 0.25
    )
    eye_strain_score = clamp(
        low_blink * 2.2
        + eye_open_penalty
        + max(0, session_minutes - 30) * 0.6
    )
    stress_score = clamp(
        session_minutes * 0.4
        + max(0, 5 - break_minutes) * 6
        + max(0, activity_bursts - 3) * 5
        + yawn_count * 4
    )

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
