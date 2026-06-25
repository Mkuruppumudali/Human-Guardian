from __future__ import annotations

import sqlite3
from datetime import datetime
from typing import Any

from .storage import DB_PATH, ensure_database


def ensure_energy_log_table(connection: sqlite3.Connection) -> None:
    connection.execute(
        '''
        CREATE TABLE IF NOT EXISTS energy_log (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            date TEXT NOT NULL,
            period TEXT NOT NULL CHECK(period IN ('morning','afternoon','evening')),
            level INTEGER NOT NULL CHECK(level BETWEEN 1 AND 3),
            timestamp TEXT NOT NULL,
            UNIQUE(date, period)
        )
        '''
    )


def log_energy(date: str, period: str, level: int) -> dict[str, Any]:
    ensure_database()
    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    try:
        ensure_energy_log_table(connection)
        now = datetime.utcnow().isoformat(timespec='seconds') + 'Z'
        connection.execute(
            '''
            INSERT INTO energy_log (date, period, level, timestamp)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(date, period) DO UPDATE SET
                level = excluded.level,
                timestamp = excluded.timestamp
            ''',
            (date, period, int(level), now),
        )
        connection.commit()
        return {'date': date, 'period': period, 'level': level, 'timestamp': now}
    finally:
        connection.close()


def get_today_energy() -> list[dict[str, Any]]:
    ensure_database()
    today = datetime.utcnow().strftime('%Y-%m-%d')
    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    try:
        ensure_energy_log_table(connection)
        rows = connection.execute(
            'SELECT * FROM energy_log WHERE date = ? ORDER BY period',
            (today,),
        ).fetchall()
        return [dict(r) for r in rows]
    finally:
        connection.close()


def clear_energy_logs() -> int:
    ensure_database()
    connection = sqlite3.connect(DB_PATH)
    try:
        ensure_energy_log_table(connection)
        n = connection.execute('DELETE FROM energy_log').rowcount
        connection.commit()
        return n
    finally:
        connection.close()
