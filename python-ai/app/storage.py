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
    """Delete wellness and activity history."""
    from .activity_store import clear_activity_data
    from .wellness_logs import clear_wellness_logs
    from .sleep_log import clear_sleep_logs
    from .energy_log import clear_energy_logs
    from .habit_streaks import clear_habit_streaks

    ensure_database()
    connection = sqlite3.connect(DB_PATH)
    try:
        cur = connection.execute('DELETE FROM session_metrics')
        n = cur.rowcount
        connection.commit()
    finally:
        connection.close()
    return (
        n
        + clear_activity_data()
        + clear_wellness_logs()
        + clear_sleep_logs()
        + clear_energy_logs()
        + clear_habit_streaks()
    )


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
    from .reports import build_weekly_report

    return build_weekly_report()


def fetch_monthly_summary() -> dict[str, object]:
    from .reports import build_monthly_report

    return build_monthly_report()
