from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any

from .activity_store import fetch_activity_history, get_today_activity
from .burnout import compute_burnout_assessment
from .profile import get_profile
from .storage import DB_PATH, ensure_database, fetch_baseline_averages
import sqlite3


def _week_bounds() -> tuple[str, str]:
    now = datetime.utcnow()
    start = now - timedelta(days=now.weekday())
    start = start.replace(hour=0, minute=0, second=0, microsecond=0)
    end = now
    return start.isoformat(), end.isoformat()


def _format_hours(seconds: int) -> str:
    h = seconds // 3600
    m = (seconds % 3600) // 60
    return f'{h}h {m}m'


def build_weekly_report() -> dict[str, Any]:
    ensure_database()
    week_start, week_end = _week_bounds()
    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    try:
        rows = connection.execute(
            '''
            SELECT * FROM session_metrics
            WHERE timestamp >= ? AND timestamp <= ?
            ORDER BY timestamp ASC
            ''',
            (week_start, week_end),
        ).fetchall()
    finally:
        connection.close()

    profile = get_profile()
    activity = fetch_activity_history(days=7)
    burnout = compute_burnout_assessment()
    baseline = fetch_baseline_averages(days=7)

    if not rows:
        return _empty_weekly(profile, burnout)

    n = len(rows)
    fatigue_avg = round(sum(r['fatigue_score'] for r in rows) / n)
    posture_avg = round(sum(r['posture_score'] for r in rows) / n)
    eye_avg = round(sum(r['eye_strain_score'] for r in rows) / n)
    stress_avg = round(sum(r['stress_score'] for r in rows) / n)
    wellness_avg = round(sum(r['wellness_score'] for r in rows) / n)

    screen_total = sum(a['screen_seconds'] for a in activity)
    work_total = sum(a['work_seconds'] for a in activity)
    ent_total = sum(a['entertainment_seconds'] for a in activity)
    breaks = sum(a['break_seconds'] for a in activity)
    water_done = sum(a['water_reminders_done'] for a in activity)

    by_day: dict[str, list[int]] = {}
    for r in rows:
        day = r['timestamp'][:10]
        by_day.setdefault(day, []).append(r['wellness_score'])

    tired_day = max(by_day.items(), key=lambda x: 100 - (sum(x[1]) / len(x[1])))[0] if by_day else '—'
    best_day = max(by_day.items(), key=lambda x: sum(x[1]) / len(x[1]))[0] if by_day else '—'

    eye_label = 'High' if eye_avg >= 60 else 'Medium' if eye_avg >= 40 else 'Low'
    fatigue_label = 'High' if fatigue_avg >= 60 else 'Medium' if fatigue_avg >= 40 else 'Low'

    markdown = f"""# Weekly Wellness Report — {profile.get('name', 'User')}

**Period:** {week_start[:10]} to {datetime.utcnow().strftime('%Y-%m-%d')}

## Summary
| Metric | Value |
|--------|-------|
| Screen time | {_format_hours(screen_total)} |
| Work time | {_format_hours(work_total)} |
| Entertainment | {_format_hours(ent_total)} |
| Average wellness | {wellness_avg}% |
| Average fatigue | {fatigue_label} ({fatigue_avg}) |
| Posture score (risk avg) | {posture_avg}% |
| Eye strain risk | {eye_label} ({eye_avg}) |
| Breaks taken | {_format_hours(breaks)} |
| Water reminders completed | {water_done} |
| Most tired day | {tired_day} |
| Best focus day | {best_day} |
| Burnout risk | {burnout['risk_level']} ({burnout['risk_score']}/100) |

## Notes
{burnout['message']}

*This report does not diagnose disease. Patterns are compared to your personal baseline ({int(baseline.get('sample_count', 0))} samples).*
"""

    return {
        'period_start': week_start[:10],
        'period_end': datetime.utcnow().strftime('%Y-%m-%d'),
        'screen_time': screen_total,
        'work_time': work_total,
        'entertainment_time': ent_total,
        'average_wellness': wellness_avg,
        'average_fatigue': fatigue_avg,
        'average_posture': posture_avg,
        'average_eye_strain': eye_avg,
        'average_stress': stress_avg,
        'breaks_seconds': breaks,
        'water_reminders_completed': water_done,
        'most_tired_day': tired_day,
        'best_focus_day': best_day,
        'burnout': burnout,
        'samples': n,
        'markdown': markdown,
    }


def _empty_weekly(profile: dict, burnout: dict) -> dict[str, Any]:
    return {
        'period_start': _week_bounds()[0][:10],
        'period_end': datetime.utcnow().strftime('%Y-%m-%d'),
        'screen_time': 0,
        'work_time': 0,
        'entertainment_time': 0,
        'average_wellness': 0,
        'average_fatigue': 0,
        'average_posture': 0,
        'average_eye_strain': 0,
        'average_stress': 0,
        'breaks_seconds': 0,
        'water_reminders_completed': 0,
        'most_tired_day': '—',
        'best_focus_day': '—',
        'burnout': burnout,
        'samples': 0,
        'markdown': f"# Weekly Wellness Report — {profile.get('name', 'User')}\n\nNo wellness snapshots yet. Use **Start Live** to begin collecting data.",
    }


def build_monthly_report() -> dict[str, Any]:
    ensure_database()
    since = (datetime.utcnow() - timedelta(days=30)).isoformat()
    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    try:
        rows = connection.execute(
            'SELECT * FROM session_metrics WHERE timestamp >= ? ORDER BY timestamp ASC',
            (since,),
        ).fetchall()
    finally:
        connection.close()

    profile = get_profile()
    activity = fetch_activity_history(days=30)
    burnout = compute_burnout_assessment()

    if not rows:
        return {
            'period': '30 days',
            'samples': 0,
            'average_wellness': 0,
            'burnout_risk': burnout['label'],
            'burnout': burnout,
            'markdown': f"# Monthly Wellness Report — {profile.get('name', 'User')}\n\nNo data for the last 30 days yet.",
        }

    n = len(rows)
    wellness_avg = round(sum(r['wellness_score'] for r in rows) / n)
    screen_total = sum(a['screen_seconds'] for a in activity)

    markdown = f"""# Monthly Wellness Report — {profile.get('name', 'User')}

**Last 30 days**

| Metric | Value |
|--------|-------|
| Total screen time | {_format_hours(screen_total)} |
| Wellness snapshots | {n} |
| Average wellness | {wellness_avg}% |
| Burnout risk | {burnout['risk_level']} — {burnout['message']} |

### Risk factors
{chr(10).join('- ' + f for f in burnout['factors'])}
"""

    return {
        'period': '30 days',
        'samples': n,
        'screen_time': screen_total,
        'average_wellness': wellness_avg,
        'average_fatigue': round(sum(r['fatigue_score'] for r in rows) / n),
        'average_posture': round(sum(r['posture_score'] for r in rows) / n),
        'average_eye_strain': round(sum(r['eye_strain_score'] for r in rows) / n),
        'average_stress': round(sum(r['stress_score'] for r in rows) / n),
        'burnout_risk': burnout['label'],
        'burnout': burnout,
        'markdown': markdown,
    }


def build_timeline(days: int = 14) -> dict[str, Any]:
    ensure_database()
    since = (datetime.utcnow() - timedelta(days=days)).isoformat()
    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    try:
        rows = connection.execute(
            '''
            SELECT timestamp, fatigue_score, posture_score, eye_strain_score,
                   stress_score, wellness_score
            FROM session_metrics WHERE timestamp >= ?
            ORDER BY timestamp ASC
            ''',
            (since,),
        ).fetchall()
    finally:
        connection.close()

    activity = fetch_activity_history(days=days)
    wellness_points = [
        {
            'time': r['timestamp'],
            'fatigue': r['fatigue_score'],
            'posture': r['posture_score'],
            'eye': r['eye_strain_score'],
            'stress': r['stress_score'],
            'wellness': r['wellness_score'],
        }
        for r in rows
    ]

    return {
        'days': days,
        'wellness_points': wellness_points,
        'activity_days': activity,
        'baseline': fetch_baseline_averages(days=7),
    }


def build_focus_hours_report() -> dict[str, Any]:
    """Return average wellness score per hour-of-day from the last 30 days."""
    ensure_database()
    since = (datetime.utcnow() - timedelta(days=30)).isoformat()
    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    try:
        rows = connection.execute(
            '''
            SELECT CAST(strftime('%H', timestamp) AS INTEGER) AS hour,
                   AVG(wellness_score) AS avg_wellness,
                   COUNT(*) AS sample_count
            FROM session_metrics
            WHERE timestamp >= ?
            GROUP BY hour
            ORDER BY hour
            ''',
            (since,),
        ).fetchall()
    finally:
        connection.close()

    hours_data = [
        {
            'hour': int(r['hour']),
            'avg_wellness': round(float(r['avg_wellness']), 1),
            'sample_count': int(r['sample_count']),
        }
        for r in rows
    ]

    best_hour = max(hours_data, key=lambda x: x['avg_wellness'])['hour'] if hours_data else None
    return {'hours': hours_data, 'best_hour': best_hour}


def build_wellness_twin() -> dict[str, Any]:
    baseline = fetch_baseline_averages(days=7)
    profile = get_profile()
    today_activity = get_today_activity()
    burnout = compute_burnout_assessment()
    samples = int(baseline.get('sample_count', 0))
    learning_pct = min(100, int((samples / 50) * 100)) if samples else 0
    ready = samples >= 10

    return {
        'learning_percent': learning_pct,
        'baseline_ready': ready,
        'samples': samples,
        'profile_name': profile.get('name', ''),
        'normal_fatigue': round(baseline.get('fatigue_score', 0), 1),
        'normal_posture': round(baseline.get('posture_score', 0), 1),
        'normal_eye_strain': round(baseline.get('eye_strain_score', 0), 1),
        'normal_wellness': round(baseline.get('wellness_score', 0), 1),
        'today_screen_hours': round(today_activity['screen_seconds'] / 3600, 1),
        'typical_screen_hours': profile.get('typical_screen_hours', 8),
        'burnout': burnout,
        'message': (
            'Your Digital Wellness Twin is active. Alerts compare today to your personal baseline.'
            if ready
            else f'Learning your patterns — {learning_pct}% toward baseline ({samples}/50 samples).'
        ),
    }
