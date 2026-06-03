from __future__ import annotations

import json
import sqlite3
from datetime import datetime
from typing import Any

from .storage import DB_PATH, ensure_database


PROFILE_DEFAULTS: dict[str, Any] = {
    'name': '',
    'age': None,
    'gender': 'prefer_not_to_say',
    'occupation': 'office_worker',
    'work_type': 'full_time',
    'wake_time': '07:00',
    'work_start': '09:00',
    'work_end': '17:00',
    'typical_screen_hours': 8,
    'water_reminder': 'normal',
    'break_reminder': 'normal',
    'health_focus': [],
    'webcam_consent': False,
    'notifications_enabled': True,
    'onboarding_completed': False,
}


def _ensure_profile_table(connection: sqlite3.Connection) -> None:
    connection.execute(
        '''
        CREATE TABLE IF NOT EXISTS user_profile (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            name TEXT NOT NULL DEFAULT '',
            age INTEGER,
            gender TEXT NOT NULL DEFAULT 'prefer_not_to_say',
            occupation TEXT NOT NULL DEFAULT 'office_worker',
            work_type TEXT NOT NULL DEFAULT 'full_time',
            wake_time TEXT NOT NULL DEFAULT '07:00',
            work_start TEXT NOT NULL DEFAULT '09:00',
            work_end TEXT NOT NULL DEFAULT '17:00',
            typical_screen_hours REAL NOT NULL DEFAULT 8,
            water_reminder TEXT NOT NULL DEFAULT 'normal',
            break_reminder TEXT NOT NULL DEFAULT 'normal',
            health_focus TEXT NOT NULL DEFAULT '[]',
            webcam_consent INTEGER NOT NULL DEFAULT 0,
            notifications_enabled INTEGER NOT NULL DEFAULT 1,
            onboarding_completed INTEGER NOT NULL DEFAULT 0,
            updated_at TEXT NOT NULL
        )
        '''
    )


def _row_to_dict(row: sqlite3.Row | None) -> dict[str, Any]:
    if row is None:
        return {**PROFILE_DEFAULTS, 'health_focus': list(PROFILE_DEFAULTS['health_focus'])}
    focus_raw = row['health_focus'] or '[]'
    try:
        health_focus = json.loads(focus_raw)
        if not isinstance(health_focus, list):
            health_focus = []
    except json.JSONDecodeError:
        health_focus = []
    return {
        'name': row['name'] or '',
        'age': row['age'],
        'gender': row['gender'] or 'prefer_not_to_say',
        'occupation': row['occupation'] or 'office_worker',
        'work_type': row['work_type'] or 'full_time',
        'wake_time': row['wake_time'] or '07:00',
        'work_start': row['work_start'] or '09:00',
        'work_end': row['work_end'] or '17:00',
        'typical_screen_hours': float(row['typical_screen_hours'] or 8),
        'water_reminder': row['water_reminder'] or 'normal',
        'break_reminder': row['break_reminder'] or 'normal',
        'health_focus': health_focus,
        'webcam_consent': bool(row['webcam_consent']),
        'notifications_enabled': bool(row['notifications_enabled']),
        'onboarding_completed': bool(row['onboarding_completed']),
        'updated_at': row['updated_at'],
    }


def get_profile() -> dict[str, Any]:
    ensure_database()
    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    try:
        _ensure_profile_table(connection)
        connection.commit()
        row = connection.execute('SELECT * FROM user_profile WHERE id = 1').fetchone()
        return _row_to_dict(row)
    finally:
        connection.close()


def save_profile(data: dict[str, Any]) -> dict[str, Any]:
    ensure_database()
    merged = {**PROFILE_DEFAULTS, **data}
    health_focus = merged.get('health_focus') or []
    if not isinstance(health_focus, list):
        health_focus = []
    health_focus = [str(x) for x in health_focus]

    age = merged.get('age')
    if age is not None and age != '':
        age = int(age)
    else:
        age = None

    now = datetime.utcnow().isoformat(timespec='seconds') + 'Z'
    connection = sqlite3.connect(DB_PATH)
    try:
        _ensure_profile_table(connection)
        connection.execute(
            '''
            INSERT INTO user_profile (
                id, name, age, gender, occupation, work_type,
                wake_time, work_start, work_end, typical_screen_hours,
                water_reminder, break_reminder, health_focus,
                webcam_consent, notifications_enabled, onboarding_completed, updated_at
            ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                age = excluded.age,
                gender = excluded.gender,
                occupation = excluded.occupation,
                work_type = excluded.work_type,
                wake_time = excluded.wake_time,
                work_start = excluded.work_start,
                work_end = excluded.work_end,
                typical_screen_hours = excluded.typical_screen_hours,
                water_reminder = excluded.water_reminder,
                break_reminder = excluded.break_reminder,
                health_focus = excluded.health_focus,
                webcam_consent = excluded.webcam_consent,
                notifications_enabled = excluded.notifications_enabled,
                onboarding_completed = excluded.onboarding_completed,
                updated_at = excluded.updated_at
            ''',
            (
                str(merged.get('name', '')).strip(),
                age,
                str(merged.get('gender', 'prefer_not_to_say')),
                str(merged.get('occupation', 'office_worker')),
                str(merged.get('work_type', 'full_time')),
                str(merged.get('wake_time', '07:00')),
                str(merged.get('work_start', '09:00')),
                str(merged.get('work_end', '17:00')),
                float(merged.get('typical_screen_hours', 8)),
                str(merged.get('water_reminder', 'normal')),
                str(merged.get('break_reminder', 'normal')),
                json.dumps(health_focus),
                1 if merged.get('webcam_consent') else 0,
                1 if merged.get('notifications_enabled', True) else 0,
                1 if merged.get('onboarding_completed') else 0,
                now,
            ),
        )
        connection.commit()
    finally:
        connection.close()
    return get_profile()
