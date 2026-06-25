from __future__ import annotations

import sqlite3
from datetime import datetime
from typing import Any

from app.storage import DB_PATH, ensure_database


def ensure_wellness_log_tables(connection: sqlite3.Connection) -> None:
    connection.execute(
        '''
        CREATE TABLE IF NOT EXISTS hourly_brightness (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            hour_bucket TEXT NOT NULL UNIQUE,
            avg_brightness REAL NOT NULL DEFAULT 0,
            sample_count INTEGER NOT NULL DEFAULT 1
        )
        '''
    )
    connection.execute(
        '''
        CREATE TABLE IF NOT EXISTS movement_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp TEXT NOT NULL,
            posture_state TEXT NOT NULL,
            sitting_duration_sec INTEGER NOT NULL DEFAULT 0,
            standing_count INTEGER NOT NULL DEFAULT 0,
            movement_score INTEGER NOT NULL DEFAULT 0,
            micro_movement_index REAL NOT NULL DEFAULT 0
        )
        '''
    )
    connection.execute(
        '''
        CREATE TABLE IF NOT EXISTS vision_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp TEXT NOT NULL,
            distance_status TEXT NOT NULL,
            lighting_status TEXT NOT NULL,
            brightness REAL NOT NULL DEFAULT 0,
            blink_rate INTEGER NOT NULL DEFAULT 0,
            eye_health_score INTEGER NOT NULL DEFAULT 0,
            face_width_ratio REAL NOT NULL DEFAULT 1
        )
        '''
    )


def update_hourly_brightness(brightness: float) -> None:
    """Upsert the running average brightness for the current UTC hour bucket."""
    if brightness <= 0:
        return
    ensure_database()
    bucket = datetime.utcnow().strftime('%Y-%m-%dT%H')
    connection = sqlite3.connect(DB_PATH)
    try:
        ensure_wellness_log_tables(connection)
        row = connection.execute(
            'SELECT avg_brightness, sample_count FROM hourly_brightness WHERE hour_bucket = ?',
            (bucket,),
        ).fetchone()
        if row is None:
            connection.execute(
                'INSERT INTO hourly_brightness (hour_bucket, avg_brightness, sample_count) VALUES (?, ?, 1)',
                (bucket, round(brightness, 2)),
            )
        else:
            n = row[1]
            new_avg = (row[0] * n + brightness) / (n + 1)
            connection.execute(
                'UPDATE hourly_brightness SET avg_brightness = ?, sample_count = ? WHERE hour_bucket = ?',
                (round(new_avg, 2), n + 1, bucket),
            )
        connection.commit()
    finally:
        connection.close()


def get_light_trend(hours: int = 8) -> list[dict[str, Any]]:
    """Return the last N hourly brightness averages."""
    ensure_database()
    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    try:
        ensure_wellness_log_tables(connection)
        rows = connection.execute(
            'SELECT hour_bucket, avg_brightness, sample_count FROM hourly_brightness '
            'ORDER BY hour_bucket DESC LIMIT ?',
            (min(hours, 24),),
        ).fetchall()
        return [dict(r) for r in reversed(rows)]
    finally:
        connection.close()


def log_movement_snapshot(data: dict[str, Any]) -> None:
    ensure_database()
    connection = sqlite3.connect(DB_PATH)
    try:
        ensure_wellness_log_tables(connection)
        connection.execute(
            '''
            INSERT INTO movement_logs (
                timestamp, posture_state, sitting_duration_sec,
                standing_count, movement_score, micro_movement_index
            ) VALUES (?, ?, ?, ?, ?, ?)
            ''',
            (
                datetime.utcnow().isoformat(timespec='seconds') + 'Z',
                str(data.get('posture_state', 'unknown')),
                int(data.get('sitting_duration_sec', 0)),
                int(data.get('standing_count', 0)),
                int(data.get('movement_score', 0)),
                float(data.get('micro_movement_index', 0)),
            ),
        )
        connection.commit()
    finally:
        connection.close()


def log_vision_snapshot(data: dict[str, Any], blink_rate: int = 0) -> None:
    ensure_database()
    connection = sqlite3.connect(DB_PATH)
    try:
        ensure_wellness_log_tables(connection)
        connection.execute(
            '''
            INSERT INTO vision_logs (
                timestamp, distance_status, lighting_status, brightness,
                blink_rate, eye_health_score, face_width_ratio
            ) VALUES (?, ?, ?, ?, ?, ?, ?)
            ''',
            (
                datetime.utcnow().isoformat(timespec='seconds') + 'Z',
                str(data.get('distance_status', 'unknown')),
                str(data.get('lighting_status', 'unknown')),
                float(data.get('brightness', 0)),
                int(blink_rate),
                int(data.get('eye_health_score', 0)),
                float(data.get('face_width_ratio', 1.0)),
            ),
        )
        connection.commit()
    finally:
        connection.close()


def get_today_wellness_summary() -> dict[str, Any]:
    ensure_database()
    today = datetime.utcnow().strftime('%Y-%m-%d')
    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    try:
        ensure_wellness_log_tables(connection)
        mov = connection.execute(
            '''
            SELECT AVG(movement_score) AS avg_movement,
                   MAX(sitting_duration_sec) AS max_sitting,
                   MAX(standing_count) AS stands
            FROM movement_logs WHERE timestamp LIKE ?
            ''',
            (f'{today}%',),
        ).fetchone()
        vis = connection.execute(
            '''
            SELECT AVG(eye_health_score) AS avg_eye,
                   AVG(brightness) AS avg_brightness
            FROM vision_logs WHERE timestamp LIKE ?
            ''',
            (f'{today}%',),
        ).fetchone()
        return {
            'avg_movement_score': round(float(mov['avg_movement'] or 0), 1) if mov else 0,
            'max_sitting_sec': int(mov['max_sitting'] or 0) if mov else 0,
            'standing_events': int(mov['stands'] or 0) if mov else 0,
            'avg_eye_health_score': round(float(vis['avg_eye'] or 0), 1) if vis else 0,
            'avg_brightness': round(float(vis['avg_brightness'] or 0), 1) if vis else 0,
        }
    finally:
        connection.close()


def clear_wellness_logs() -> int:
    ensure_database()
    connection = sqlite3.connect(DB_PATH)
    try:
        ensure_wellness_log_tables(connection)
        n1 = connection.execute('DELETE FROM movement_logs').rowcount
        n2 = connection.execute('DELETE FROM vision_logs').rowcount
        n3 = connection.execute('DELETE FROM hourly_brightness').rowcount
        connection.commit()
        return n1 + n2 + n3
    finally:
        connection.close()
