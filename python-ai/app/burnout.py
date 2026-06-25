from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any

from .activity_store import fetch_activity_history, get_today_activity
from .storage import DB_PATH, ensure_database
import sqlite3


def compute_burnout_assessment() -> dict[str, Any]:
    """Long-term burnout risk from wellness + screen/break trends."""
    ensure_database()
    since = (datetime.utcnow() - timedelta(days=21)).isoformat()
    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    try:
        rows = connection.execute(
            '''
            SELECT timestamp, wellness_score, fatigue_score, stress_score
            FROM session_metrics WHERE timestamp >= ?
            ORDER BY timestamp ASC
            ''',
            (since,),
        ).fetchall()
    finally:
        connection.close()

    activity_days = fetch_activity_history(days=21)
    today = get_today_activity()

    factors: list[str] = []
    score = 20

    samples_needed = 5
    if len(rows) < samples_needed:
        remaining = samples_needed - len(rows)
        return {
            'risk_score': score,
            'risk_level': 'low',
            'label': 'insufficient_data',
            'message': 'Keep using HumanGuardian for a few more days to estimate burnout risk.',
            'factors': ['Need more wellness snapshots'],
            'samples': len(rows),
            'samples_needed': samples_needed,
            'samples_remaining': remaining,
        }

    wellness = [r['wellness_score'] for r in rows]
    recent = wellness[-max(7, len(wellness) // 3):]
    prior = wellness[: max(7, len(wellness) // 3)]
    recent_avg = sum(recent) / len(recent)
    prior_avg = sum(prior) / len(prior) if prior else recent_avg

    if recent_avg <= prior_avg - 12:
        score += 25
        factors.append('Wellness score trending down over 3 weeks')
    if recent_avg < 55:
        score += 15
        factors.append('Recent average wellness below 55%')

    fatigue_recent = sum(r['fatigue_score'] for r in rows[-14:]) / min(14, len(rows))
    if fatigue_recent > 55:
        score += 15
        factors.append('Elevated fatigue pattern')

    if activity_days:
        screen_trend = [d['screen_seconds'] for d in activity_days[-7:]]
        if len(screen_trend) >= 3 and screen_trend[-1] > screen_trend[0] * 1.25:
            score += 12
            factors.append('Screen time increasing week over week')
        avg_break = sum(d.get('break_seconds', 0) for d in activity_days[-7:]) / len(activity_days[-7:])
        if avg_break < 600:
            score += 12
            factors.append('Few restorative breaks logged')

    if today['work_seconds'] > today['entertainment_seconds'] * 4 and today['screen_seconds'] > 8 * 3600:
        score += 8
        factors.append('Long work-heavy screen day today')

    score = max(0, min(100, score))
    if score >= 70:
        level, label = 'high', 'increasing'
        message = 'Your burnout risk is increasing compared to recent weeks. Plan extra breaks and rest.'
    elif score >= 45:
        level, label = 'medium', 'elevated'
        message = 'Some burnout signals are building. Consider shorter sessions and more hydration breaks.'
    else:
        level, label = 'low', 'stable'
        message = 'Burnout risk looks stable relative to your recent patterns.'

    return {
        'risk_score': score,
        'risk_level': level,
        'label': label,
        'message': message,
        'factors': factors[:5] or ['Patterns within normal range'],
        'recent_wellness_avg': round(recent_avg, 1),
        'prior_wellness_avg': round(prior_avg, 1),
    }
