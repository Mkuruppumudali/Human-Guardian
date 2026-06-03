import sqlite3
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

from .scoring import WellnessSnapshot


ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / 'data'
DB_PATH = DATA_DIR / 'human_guardian.db'


def ensure_database() -> Path:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(DB_PATH)
    try:
        connection.execute(
            '''
            CREATE TABLE IF NOT EXISTS session_metrics (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                timestamp TEXT NOT NULL,
                fatigue_score INTEGER NOT NULL,
                posture_score INTEGER NOT NULL,
                eye_strain_score INTEGER NOT NULL,
                stress_score INTEGER NOT NULL,
                wellness_score INTEGER NOT NULL,
                notes TEXT NOT NULL
            )
            '''
        )
        connection.execute(
            '''
            CREATE TABLE IF NOT EXISTS app_settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            )
            '''
        )
        connection.commit()
    finally:
        connection.close()
    return DB_PATH


def save_snapshot(snapshot: WellnessSnapshot) -> None:
    ensure_database()
    connection = sqlite3.connect(DB_PATH)
    try:
        connection.execute(
            '''
            INSERT INTO session_metrics (
                timestamp,
                fatigue_score,
                posture_score,
                eye_strain_score,
                stress_score,
                wellness_score,
                notes
            ) VALUES (?, ?, ?, ?, ?, ?, ?)
            ''',
            (
                snapshot.timestamp,
                snapshot.fatigue_score,
                snapshot.posture_score,
                snapshot.eye_strain_score,
                snapshot.stress_score,
                snapshot.wellness_score,
                snapshot.notes,
            ),
        )
        connection.commit()
    finally:
        connection.close()


def fetch_recent(limit: int = 14) -> list[dict[str, object]]:
    ensure_database()
    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    try:
        rows = connection.execute(
            '''
            SELECT timestamp, fatigue_score, posture_score, eye_strain_score, stress_score, wellness_score, notes
            FROM session_metrics
            ORDER BY id DESC
            LIMIT ?
            ''',
            (limit,),
        ).fetchall()
        return [dict(row) for row in rows]
    finally:
        connection.close()


def clear_all_data() -> int:
    """Delete wellness history. Returns number of rows removed."""
    ensure_database()
    connection = sqlite3.connect(DB_PATH)
    try:
        cur = connection.execute('DELETE FROM session_metrics')
        connection.commit()
        return cur.rowcount
    finally:
        connection.close()


def get_setting(key: str, default: str = '') -> str:
    ensure_database()
    connection = sqlite3.connect(DB_PATH)
    try:
        row = connection.execute(
            'SELECT value FROM app_settings WHERE key = ?', (key,)
        ).fetchone()
        return row[0] if row else default
    finally:
        connection.close()


def set_setting(key: str, value: str) -> None:
    ensure_database()
    connection = sqlite3.connect(DB_PATH)
    try:
        connection.execute(
            '''
            INSERT INTO app_settings (key, value) VALUES (?, ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value
            ''',
            (key, value),
        )
        connection.commit()
    finally:
        connection.close()


def is_monitoring_paused() -> bool:
    return get_setting('monitoring_paused', '0') == '1'


def fetch_baseline_averages(days: int = 7) -> dict[str, float]:
    ensure_database()
    since = (datetime.utcnow() - timedelta(days=days)).isoformat()
    connection = sqlite3.connect(DB_PATH)
    try:
        row = connection.execute(
            '''
            SELECT
                COUNT(*) AS sample_count,
                AVG(fatigue_score) AS fatigue_score,
                AVG(posture_score) AS posture_score,
                AVG(eye_strain_score) AS eye_strain_score,
                AVG(stress_score) AS stress_score,
                AVG(wellness_score) AS wellness_score
            FROM session_metrics
            WHERE timestamp >= ?
            ''',
            (since,),
        ).fetchone()
        if not row or row[0] == 0:
            return {'sample_count': 0.0}
        return {
            'sample_count': float(row[0]),
            'fatigue_score': float(row[1] or 0),
            'posture_score': float(row[2] or 0),
            'eye_strain_score': float(row[3] or 0),
            'stress_score': float(row[4] or 0),
            'wellness_score': float(row[5] or 0),
        }
    finally:
        connection.close()


def fetch_weekly_summary() -> dict[str, Any]:
    items = fetch_recent(limit=500)
    if not items:
        return {
            'screen_sessions': 0,
            'average_wellness': 0,
            'average_fatigue': 0,
            'average_posture': 0,
            'average_eye_strain': 0,
            'breaks_recorded': len(items),
        }
    n = len(items)
    return {
        'screen_sessions': n,
        'average_wellness': round(sum(i['wellness_score'] for i in items) / n),
        'average_fatigue': round(sum(i['fatigue_score'] for i in items) / n),
        'average_posture': round(sum(i['posture_score'] for i in items) / n),
        'average_eye_strain': round(sum(i['eye_strain_score'] for i in items) / n),
        'samples': n,
    }


def fetch_monthly_summary() -> dict[str, object]:
    ensure_database()
    since = (datetime.utcnow() - timedelta(days=30)).isoformat()
    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    try:
        rows = connection.execute(
            '''
            SELECT timestamp, wellness_score
            FROM session_metrics
            WHERE timestamp >= ?
            ORDER BY timestamp DESC
            ''',
            (since,),
        ).fetchall()
        if not rows:
            return {
                'screen_sessions': 0,
                'average_wellness': 0,
                'average_fatigue': 0,
                'average_posture': 0,
                'average_eye_strain': 0,
                'samples': 0,
                'burnout_risk': 'stable',
            }

        scores = [row['wellness_score'] for row in rows]
        recent_scores = scores[:7]
        prior_scores = scores[7:14]
        risk = 'stable'
        if len(prior_scores) >= 3:
            recent_avg = sum(recent_scores) / len(recent_scores)
            prior_avg = sum(prior_scores) / len(prior_scores)
            if recent_avg <= prior_avg - 10:
                risk = 'increasing'
            elif recent_avg >= prior_avg + 10:
                risk = 'improving'

        values = connection.execute(
            '''
            SELECT
                AVG(fatigue_score) AS fatigue_score,
                AVG(posture_score) AS posture_score,
                AVG(eye_strain_score) AS eye_strain_score,
                AVG(stress_score) AS stress_score,
                AVG(wellness_score) AS wellness_score
            FROM session_metrics
            WHERE timestamp >= ?
            ''',
            (since,),
        ).fetchone()

        return {
            'screen_sessions': len(rows),
            'average_wellness': round(values['wellness_score'] or 0),
            'average_fatigue': round(values['fatigue_score'] or 0),
            'average_posture': round(values['posture_score'] or 0),
            'average_eye_strain': round(values['eye_strain_score'] or 0),
            'average_stress': round(values['stress_score'] or 0),
            'samples': len(rows),
            'burnout_risk': risk,
        }
    finally:
        connection.close()
