from __future__ import annotations

from typing import Any


def generate_reminders(
    *,
    fatigue_score: int,
    posture_score: int,
    eye_strain_score: int,
    stress_score: int,
    wellness_score: int,
    blink_rate: int,
    session_minutes: int,
    break_minutes: int,
    yawn_count: int,
    baseline: dict[str, float] | None,
) -> list[str]:
    """Return short, non-medical reminder strings based on current scores."""
    reminders: list[str] = []
    baseline = baseline or {}

    avg_fatigue = baseline.get('fatigue_score', 45.0)
    avg_posture = baseline.get('posture_score', 35.0)
    avg_eye = baseline.get('eye_strain_score', 40.0)

    if session_minutes >= 60 and break_minutes < 3:
        reminders.append('You have been working for about an hour. Take a 3-minute break.')

    if blink_rate < 8 and session_minutes >= 20:
        reminders.append('Your blink rate is low. Rest your eyes for 20 seconds.')

    if eye_strain_score >= 65:
        reminders.append('You have been staring at the screen for a long time. Look 20 feet away for 20 seconds.')

    if posture_score >= 55:
        reminders.append('Your posture looks strained. Sit straight and relax your shoulders.')

    if yawn_count >= 2 and fatigue_score >= 50:
        reminders.append('You look more tired than usual. Consider a 5-minute rest.')

    if stress_score >= 60:
        reminders.append('Your stress signals are higher than usual. Try a short breathing break.')

    if session_minutes >= 120 and break_minutes < 8:
        reminders.append('You have worked 2 hours with few breaks. Drink some water and stretch.')

    if baseline and avg_fatigue > 0:
        delta = ((fatigue_score - avg_fatigue) / avg_fatigue) * 100.0
        if delta >= 25:
            reminders.append(
                f"Today's fatigue pattern is about {int(delta)}% above your recent baseline."
            )

    if wellness_score < 50 and not reminders:
        reminders.append(
            'Your wellness pattern differs from usual. If you feel unwell, consider resting.'
        )

    return reminders[:4]
