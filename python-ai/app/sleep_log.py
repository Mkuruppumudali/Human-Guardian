from __future__ import annotations

import sqlite3
from datetime import datetime
from typing import Any

from .storage import DB_PATH, ensure_database


def ensure_sleep_log_table(connection: sqlite3.Connection) -> None:
    connection.execute(
        '''
        CREATE TABLE IF NOT EXISTS sleep_log (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            date TEXT NOT NULL UNIQUE,
            hours_slept REAL NOT NULL,
            quality INTEGER NOT NULL CHECK(quality BETWEEN 1 AND 5),
            timestamp TEXT NOT NULL
        )
        '''
    )


def log_sleep(date: str, hours_slept: float, quality: int) -> dict[str, Any]:
    ensure_database()
    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    try:
        ensure_sleep_log_table(connection)
        now = datetime.utcnow().isoformat(timespec='seconds') + 'Z'
        connection.execute(
            '''
            INSERT INTO sleep_log (date, hours_slept, quality, timestamp)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(date) DO UPDATE SET
                hours_slept = excluded.hours_slept,
                quality = excluded.quality,
                timestamp = excluded.timestamp
            ''',
            (date, round(float(hours_slept), 1), int(quality), now),
        )
        connection.commit()
        return {'date': date, 'hours_slept': hours_slept, 'quality': quality, 'timestamp': now}
    finally:
        connection.close()


def get_today_sleep() -> dict[str, Any] | None:
    ensure_database()
    today = datetime.utcnow().strftime('%Y-%m-%d')
    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    try:
        ensure_sleep_log_table(connection)
        row = connection.execute(
            'SELECT * FROM sleep_log WHERE date = ?', (today,)
        ).fetchone()
        return dict(row) if row else None
    finally:
        connection.close()


def get_sleep_history(days: int = 14) -> list[dict[str, Any]]:
    ensure_database()
    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    try:
        ensure_sleep_log_table(connection)
        rows = connection.execute(
            'SELECT * FROM sleep_log ORDER BY date DESC LIMIT ?', (days,)
        ).fetchall()
        return [dict(r) for r in rows]
    finally:
        connection.close()


def clear_sleep_logs() -> int:
    ensure_database()
    connection = sqlite3.connect(DB_PATH)
    try:
        ensure_sleep_log_table(connection)
        n = connection.execute('DELETE FROM sleep_log').rowcount
        connection.commit()
        return n
    finally:
        connection.close()
