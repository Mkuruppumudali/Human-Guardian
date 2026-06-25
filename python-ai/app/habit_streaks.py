from __future__ import annotations

import sqlite3
from datetime import datetime, timedelta
from typing import Any

from .storage import DB_PATH, ensure_database


def ensure_habit_streak_table(connection: sqlite3.Connection) -> None:
    connection.execute(
        '''
        CREATE TABLE IF NOT EXISTS daily_habits (
            date TEXT PRIMARY KEY,
            water_met INTEGER NOT NULL DEFAULT 0,
            break_met INTEGER NOT NULL DEFAULT 0,
            posture_met INTEGER NOT NULL DEFAULT 0,
            updated_at TEXT NOT NULL
        )
        '''
    )


def _today() -> str:
    return datetime.utcnow().strftime('%Y-%m-%d')


def mark_habit(date: str, habit: str, met: bool = True) -> None:
    if habit not in ('water', 'break', 'posture'):
        return
    ensure_database()
    connection = sqlite3.connect(DB_PATH)
    try:
        ensure_habit_streak_table(connection)
        now = datetime.utcnow().isoformat(timespec='seconds') + 'Z'
        row = connection.execute(
            'SELECT date FROM daily_habits WHERE date = ?', (date,)
        ).fetchone()
        if row is None:
            connection.execute(
                '''
                INSERT INTO daily_habits (date, water_met, break_met, posture_met, updated_at)
                VALUES (?, 0, 0, 0, ?)
                ''',
                (date, now),
            )
        col = f'{habit}_met'
        connection.execute(
            f'UPDATE daily_habits SET {col} = ?, updated_at = ? WHERE date = ?',
            (1 if met else 0, now, date),
        )
        connection.commit()
    finally:
        connection.close()


def _count_streak(rows: list[dict[str, Any]], col: str) -> int:
    """Count consecutive days from most recent backward where col == 1."""
    streak = 0
    today = _today()
    today_dt = datetime.strptime(today, '%Y-%m-%d')
    for i, row in enumerate(rows):
        expected = (today_dt - timedelta(days=i)).strftime('%Y-%m-%d')
        if row['date'] != expected:
            break
        if row[col]:
            streak += 1
        else:
            break
    return streak


def compute_streaks() -> dict[str, Any]:
    ensure_database()
    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    try:
        ensure_habit_streak_table(connection)
        rows = connection.execute(
            'SELECT * FROM daily_habits ORDER BY date DESC LIMIT 60'
        ).fetchall()
        data = [dict(r) for r in rows]
    finally:
        connection.close()

    return {
        'water_streak': _count_streak(data, 'water_met'),
        'break_streak': _count_streak(data, 'break_met'),
        'posture_streak': _count_streak(data, 'posture_met'),
    }


def auto_mark_posture(posture_score: int) -> None:
    """Called once per save interval. Marks posture met if score is acceptable."""
    today = _today()
    met = posture_score < 55
    mark_habit(today, 'posture', met=met)


def clear_habit_streaks() -> int:
    ensure_database()
    connection = sqlite3.connect(DB_PATH)
    try:
        ensure_habit_streak_table(connection)
        n = connection.execute('DELETE FROM daily_habits').rowcount
        connection.commit()
        return n
    finally:
        connection.close()
