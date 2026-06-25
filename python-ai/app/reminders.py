from __future__ import annotations

import time
from datetime import datetime
from typing import Any

from .activity_store import get_today_activity, record_water_reminder
from .profile import get_profile

# Module-level state for stretch cooldown
_last_stretch_at: float = 0.0
_STRETCH_INTERVAL_S = 600.0  # 10 minutes minimum between stretch guides


def record_stretch_done() -> None:
    global _last_stretch_at
    _last_stretch_at = time.time()


def _break_interval_minutes(level: str) -> int:
    return {'light': 75, 'normal': 55, 'frequent': 40}.get(level, 55)


def _water_interval_minutes(level: str, work_hours: float) -> int:
    base = {'light': 120, 'normal': 90, 'frequent': 60}.get(level, 90)
    if work_hours >= 10:
        return max(45, base - 15)
    return base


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
    activity: dict[str, Any] | None = None,
    profile: dict[str, Any] | None = None,
    movement: dict[str, Any] | None = None,
    vision: dict[str, Any] | None = None,
    neck_forward: float = 0.0,
    wrist_score: int = 100,
    focus_streak_min: float = 0.0,
    meeting_minutes: float = 0.0,
) -> list[dict[str, Any]]:
    """Return reminder objects with kind + message for UI and notifications."""
    reminders: list[dict[str, Any]] = []
    baseline = baseline or {}
    profile = profile or get_profile()
    activity = activity or get_today_activity()
    movement = movement or {}
    vision = vision or {}

    health_focus = set(profile.get('health_focus') or [])
    break_level = profile.get('break_reminder', 'normal')
    water_level = profile.get('water_reminder', 'normal')
    work_hours = float(profile.get('typical_screen_hours', 8))

    screen_min = max(session_minutes, activity.get('screen_seconds', 0) // 60)
    work_sec = activity.get('work_seconds', 0)
    ent_sec = activity.get('entertainment_seconds', 0)
    interactions = activity.get('interaction_count', 0)

    break_every = _break_interval_minutes(break_level)
    water_every = _water_interval_minutes(water_level, work_hours)

    avg_fatigue = baseline.get('fatigue_score', 45.0)

    def add(kind: str, message: str, **extra: Any) -> None:
        if len(reminders) < 6:
            entry: dict[str, Any] = {'kind': kind, 'message': message}
            entry.update(extra)
            reminders.append(entry)

    # --- Break reminder (with optional stretch guide) ---
    if screen_min >= break_every and break_minutes < 3:
        stretch_due = (time.time() - _last_stretch_at) >= _STRETCH_INTERVAL_S
        add(
            'break',
            f'You have worked about {screen_min} minutes. Take a {3 if break_level == "frequent" else 5}-minute break.',
            stretch_guide=stretch_due,
        )

    # --- Eye strain ---
    if 'eye_strain' in health_focus or not health_focus:
        if blink_rate < 8 and screen_min >= 20:
            add('eye', 'Your blink rate is low. Rest your eyes for 20 seconds (20-20-20 rule).')
        if eye_strain_score >= 65:
            add('eye', 'You have been staring at the screen for a long time. Look 20 feet away for 20 seconds.')

    # --- Posture ---
    if 'posture' in health_focus or not health_focus:
        if posture_score >= 55:
            add('posture', 'Your posture looks strained. Sit straight and relax your shoulders.')

    # --- Neck forward head posture ---
    if neck_forward >= 12.0:
        add('neck', 'Forward head posture detected. Retract your chin and align your ears over your shoulders.')

    # --- Fatigue ---
    if 'fatigue' in health_focus or not health_focus:
        if yawn_count >= 2 and fatigue_score >= 50:
            add('fatigue', 'You look more tired than usual. Consider a 5-minute rest.')

    # --- Stress ---
    if 'stress' in health_focus or not health_focus:
        stress_from_activity = interactions > 200 and screen_min > 30
        if stress_score >= 60 or stress_from_activity:
            add('stress', 'Your stress signals are higher than usual. Try a short breathing break.')

    # --- Hydration ---
    if 'hydration' in health_focus or not health_focus:
        last_water_sent = activity.get('water_reminders_sent', 0)
        work_min = work_sec // 60
        if work_min >= water_every and last_water_sent <= work_min // water_every:
            add('water', f'You have worked {work_min} minutes with focus on work apps. Drink some water.')
            record_water_reminder(sent=True, completed=False)

    # --- Extended screen time break ---
    if screen_min >= 120 and break_minutes < 8:
        add('break', 'You have worked 2 hours with few breaks. Stand up and walk for 2 minutes.')

    # --- Sitting / movement ---
    sit_min = float(movement.get('sitting_duration_min', 0))
    posture_state = str(movement.get('posture_state', ''))
    micro = float(movement.get('micro_movement_index', 1))
    posture_in_movement = int(movement.get('posture_score', posture_score))
    poor_posture = posture_in_movement >= 55
    low_movement = micro < 0.15

    if sit_min >= 55 and posture_state in ('sitting',):
        context_parts: list[str] = []
        if sit_min >= 55:
            context_parts.append(f'You have been sitting for {int(sit_min)} minutes')
        qualifiers: list[str] = []
        if poor_posture:
            qualifiers.append('poor posture')
        if low_movement:
            qualifiers.append('little movement')
        if qualifiers:
            context_parts.append('with ' + ' and '.join(qualifiers))
        if sit_min >= 90 or (poor_posture and low_movement):
            detail = ' '.join(context_parts).strip()
            action = (
                'Stand up, stretch your neck, and walk for 2 minutes.'
                if sit_min >= 90
                else 'Stretch your shoulders and neck, then stand for a minute.'
            )
            add('movement', f'{detail}. {action}' if detail else action)
        elif low_movement:
            add('movement', 'Very little body movement detected. Stretch your shoulders and neck.')

    # --- Vision / distance ---
    if vision.get('distance_status') == 'too_close':
        add('vision', 'Your face is too close to the screen. Move back to a comfortable distance.')
    elif vision.get('distance_status') == 'too_far':
        add('vision', 'You are too far from the screen. Move closer to reduce eye strain from squinting.')
    if vision.get('lighting_status') == 'low':
        add('vision', 'Room lighting is low for extended screen use. Add light or reduce screen brightness.')
    focus_sec = int(vision.get('focus_duration_sec', 0))
    if focus_sec >= 20 * 60:
        add('vision', 'Continuous screen focus for 20+ minutes. Look away from the screen for 20 seconds.')
    eye_health = int(vision.get('eye_health_score', 100))
    if eye_health < 50 and screen_min >= 15:
        add('vision', f'Eye health score is {eye_health}/100. Take a short vision break.')

    # --- Entertainment overuse ---
    if ent_sec > work_sec and screen_min > 90:
        add('screen', 'Entertainment screen time is high today. Consider a short reset before continuing.')

    # --- Deep focus streak ---
    if focus_streak_min >= 45.0:
        add(
            'focus',
            f'You have been in deep focus for {int(focus_streak_min)} minutes. '
            'Take a 5-minute cognitive break to maintain mental clarity.',
        )

    # --- Meeting fatigue ---
    if meeting_minutes >= 90.0:
        add(
            'meeting',
            f'{int(meeting_minutes)} minutes of consecutive meetings. '
            'Take a 10-minute break before your next call.',
        )

    # --- Late-night working ---
    work_end = str(profile.get('work_end', '17:00'))
    try:
        we_h, we_m = map(int, work_end.split(':')[:2])
        now_local = datetime.now()
        overtime_min = (now_local.hour * 60 + now_local.minute) - (we_h * 60 + we_m)
        if overtime_min >= 30 and screen_min > 0:
            add(
                'late_night',
                f'You are working {overtime_min} minutes past your work end time ({work_end}). '
                'Consider wrapping up to protect your recovery.',
            )
    except (ValueError, AttributeError):
        pass

    # --- Blue light reminder ---
    blue_after_str = str(profile.get('blue_light_after', '20:00'))
    try:
        bl_h = int(blue_after_str.split(':')[0])
        now_h = datetime.now().hour
        if now_h >= bl_h and activity.get('screen_seconds', 0) >= 1800:
            add(
                'blue_light',
                f'Over 30 minutes of screen time after {blue_after_str}. '
                'Enable blue light filter or Night Mode to protect your sleep.',
            )
    except (ValueError, AttributeError):
        pass

    # --- Baseline fatigue delta ---
    if baseline and avg_fatigue > 0:
        delta = ((fatigue_score - avg_fatigue) / avg_fatigue) * 100.0
        if delta >= 25:
            add(
                'baseline',
                f"Today's fatigue is about {int(delta)}% above your 7-day baseline.",
            )

    # --- Burnout / general wellness ---
    if 'burnout' in health_focus and wellness_score < 50:
        add('burnout', 'Wellness is below your usual range. Plan a restorative break soon.')

    if wellness_score < 50 and not reminders:
        add(
            'wellness',
            'Your wellness pattern differs from usual. If you feel unwell, consider resting.',
        )

    return reminders
