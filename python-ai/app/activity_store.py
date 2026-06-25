from __future__ import annotations

import collections
import sqlite3
import threading
import time
from datetime import datetime, timedelta
from typing import Any

from .app_classifier import classify_window_title
from .focus_tracker import FocusTracker
from .meeting_tracker import MeetingTracker
from .storage import DB_PATH, ensure_database

_activity_hints_lock = threading.Lock()
_latest_activity_hints: dict[str, int | float] = {
    'system_idle_sec': 0,
    'updated_at': 0.0,
}

# Wrist strain: store (timestamp, interaction_count) pairs for a 10-minute rolling window
_interaction_window: collections.deque[tuple[float, int]] = collections.deque()
_last_interaction_count: int = 0

# App switch rate tracking (per-hour)
_app_switch_events: collections.deque[float] = collections.deque()
_last_app_for_switch: str = ''

# Module-level trackers (reset daily by the trackers themselves)
_focus_tracker = FocusTracker()
_meeting_tracker = MeetingTracker()


def get_activity_hints() -> dict[str, int | float]:
    """Latest keyboard/mouse idle hint from the most recent activity sync."""
    with _activity_hints_lock:
        return dict(_latest_activity_hints)


def compute_wrist_score() -> int:
    """0-100 wrist health score based on typing intensity over the last 10 minutes.
    Score 100 = resting, 0 = extremely high intensity (~200+ interactions/10 min).
    """
    now = time.time()
    cutoff = now - 600.0  # 10 minutes
    while _interaction_window and _interaction_window[0][0] < cutoff:
        _interaction_window.popleft()

    if len(_interaction_window) < 2:
        return 100

    interactions_in_window = _interaction_window[-1][1] - _interaction_window[0][1]
    interactions_in_window = max(0, interactions_in_window)
    score = max(0, min(100, int(100 - (interactions_in_window / 200.0) * 100)))
    return score


def app_switches_per_hour() -> float:
    """Return app switch events per hour over the last 60 minutes."""
    now = time.time()
    cutoff = now - 3600.0
    while _app_switch_events and _app_switch_events[0] < cutoff:
        _app_switch_events.popleft()
    elapsed_h = max(1.0 / 60, (now - (cutoff if _app_switch_events else now)) / 3600.0)
    return len(_app_switch_events) / elapsed_h


def get_focus_metrics(system_idle_sec: int, active_window: str, category: str) -> dict[str, Any]:
    return _focus_tracker.update(system_idle_sec, active_window, category)


def get_meeting_metrics(category: str, tick_seconds: int) -> dict[str, Any]:
    return _meeting_tracker.update(category, tick_seconds)


def ensure_activity_tables(connection: sqlite3.Connection) -> None:
    connection.execute(
        '''
        CREATE TABLE IF NOT EXISTS daily_activity (
            date TEXT PRIMARY KEY,
            screen_seconds INTEGER NOT NULL DEFAULT 0,
            active_seconds INTEGER NOT NULL DEFAULT 0,
            idle_seconds INTEGER NOT NULL DEFAULT 0,
            interaction_count INTEGER NOT NULL DEFAULT 0,
            work_seconds INTEGER NOT NULL DEFAULT 0,
            entertainment_seconds INTEGER NOT NULL DEFAULT 0,
            break_seconds INTEGER NOT NULL DEFAULT 0,
            meeting_seconds INTEGER NOT NULL DEFAULT 0,
            water_reminders_sent INTEGER NOT NULL DEFAULT 0,
            water_reminders_done INTEGER NOT NULL DEFAULT 0,
            last_active_window TEXT NOT NULL DEFAULT '',
            updated_at TEXT NOT NULL
        )
        '''
    )
    # Migration: add meeting_seconds column if it doesn't exist
    try:
        connection.execute('ALTER TABLE daily_activity ADD COLUMN meeting_seconds INTEGER NOT NULL DEFAULT 0')
        connection.commit()
    except sqlite3.OperationalError:
        pass  # Column already exists

    connection.execute(
        '''
        CREATE TABLE IF NOT EXISTS app_usage (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            date TEXT NOT NULL,
            window_title TEXT NOT NULL,
            category TEXT NOT NULL,
            seconds INTEGER NOT NULL DEFAULT 0,
            UNIQUE(date, window_title)
        )
        '''
    )
    connection.execute(
        '''
        CREATE TABLE IF NOT EXISTS reminder_events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp TEXT NOT NULL,
            kind TEXT NOT NULL,
            message TEXT NOT NULL,
            completed INTEGER NOT NULL DEFAULT 0
        )
        '''
    )


def _today() -> str:
    return datetime.utcnow().strftime('%Y-%m-%d')


def sync_activity(payload: dict[str, Any]) -> dict[str, Any]:
    global _last_app_for_switch, _last_interaction_count
    with _activity_hints_lock:
        _latest_activity_hints = {
            'system_idle_sec': int(payload.get('system_idle_sec', 0)),
            'updated_at': time.time(),
        }

    ensure_database()
    today = str(payload.get('date') or _today())
    connection = sqlite3.connect(DB_PATH)
    try:
        ensure_activity_tables(connection)
        window_title = str(payload.get('active_window') or '').strip()[:240]
        category = classify_window_title(window_title) if window_title else 'neutral'
        tick = int(payload.get('tick_seconds', 1))

        # Track interaction rate for wrist strain
        new_interactions = int(payload.get('interaction_count', 0))
        _interaction_window.append((time.time(), new_interactions))

        # Track app switches for cognitive load
        if window_title and _last_app_for_switch and window_title != _last_app_for_switch:
            _app_switch_events.append(time.time())
        if window_title:
            _last_app_for_switch = window_title

        row = connection.execute(
            'SELECT * FROM daily_activity WHERE date = ?', (today,)
        ).fetchone()

        screen = int(payload.get('screen_seconds', 0))
        active = int(payload.get('active_seconds', 0))
        idle = int(payload.get('idle_seconds', 0))
        interactions = int(payload.get('interaction_count', 0))

        work_add = tick if category in ('work', 'meeting') else 0
        ent_add = tick if category == 'entertainment' else 0
        break_add = tick if category == 'break' else 0
        meeting_add = tick if category == 'meeting' else 0

        now = datetime.utcnow().isoformat(timespec='seconds') + 'Z'

        if row is None:
            connection.execute(
                '''
                INSERT INTO daily_activity (
                    date, screen_seconds, active_seconds, idle_seconds, interaction_count,
                    work_seconds, entertainment_seconds, break_seconds, meeting_seconds,
                    water_reminders_sent, water_reminders_done, last_active_window, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?)
                ''',
                (today, screen, active, idle, interactions, work_add, ent_add, break_add,
                 meeting_add, window_title, now),
            )
        else:
            connection.execute(
                '''
                UPDATE daily_activity SET
                    screen_seconds = ?,
                    active_seconds = ?,
                    idle_seconds = ?,
                    interaction_count = ?,
                    work_seconds = work_seconds + ?,
                    entertainment_seconds = entertainment_seconds + ?,
                    break_seconds = break_seconds + ?,
                    meeting_seconds = meeting_seconds + ?,
                    last_active_window = ?,
                    updated_at = ?
                WHERE date = ?
                ''',
                (screen, active, idle, interactions, work_add, ent_add, break_add, meeting_add,
                 window_title or (row['last_active_window'] if hasattr(row, '__getitem__') else ''),
                 now, today),
            )

        if window_title and tick > 0:
            connection.execute(
                '''
                INSERT INTO app_usage (date, window_title, category, seconds)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(date, window_title) DO UPDATE SET
                    seconds = seconds + excluded.seconds,
                    category = excluded.category
                ''',
                (today, window_title, category, tick),
            )

        connection.commit()
        return get_today_activity()
    finally:
        connection.close()


def get_today_activity() -> dict[str, Any]:
    ensure_database()
    today = _today()
    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    try:
        ensure_activity_tables(connection)
        row = connection.execute('SELECT * FROM daily_activity WHERE date = ?', (today,)).fetchone()
        apps = connection.execute(
            '''
            SELECT window_title, category, seconds FROM app_usage
            WHERE date = ? ORDER BY seconds DESC LIMIT 12
            ''',
            (today,),
        ).fetchall()
        if row is None:
            return {
                'date': today,
                'screen_seconds': 0,
                'active_seconds': 0,
                'idle_seconds': 0,
                'interaction_count': 0,
                'work_seconds': 0,
                'entertainment_seconds': 0,
                'break_seconds': 0,
                'meeting_seconds': 0,
                'water_reminders_sent': 0,
                'water_reminders_done': 0,
                'last_active_window': '',
                'top_apps': [],
            }
        return {
            'date': row['date'],
            'screen_seconds': row['screen_seconds'],
            'active_seconds': row['active_seconds'],
            'idle_seconds': row['idle_seconds'],
            'interaction_count': row['interaction_count'],
            'work_seconds': row['work_seconds'],
            'entertainment_seconds': row['entertainment_seconds'],
            'break_seconds': row['break_seconds'],
            'meeting_seconds': int(row['meeting_seconds']) if 'meeting_seconds' in row.keys() else 0,
            'water_reminders_sent': row['water_reminders_sent'],
            'water_reminders_done': row['water_reminders_done'],
            'last_active_window': row['last_active_window'],
            'top_apps': [dict(a) for a in apps],
        }
    finally:
        connection.close()


def record_water_reminder(sent: bool = True, completed: bool = False) -> None:
    ensure_database()
    today = _today()
    connection = sqlite3.connect(DB_PATH)
    try:
        ensure_activity_tables(connection)
        row = connection.execute('SELECT date FROM daily_activity WHERE date = ?', (today,)).fetchone()
        if row is None:
            sync_activity({'date': today, 'screen_seconds': 0, 'active_seconds': 0,
                          'idle_seconds': 0, 'interaction_count': 0})
        if sent:
            connection.execute(
                'UPDATE daily_activity SET water_reminders_sent = water_reminders_sent + 1 WHERE date = ?',
                (today,),
            )
        if completed:
            connection.execute(
                'UPDATE daily_activity SET water_reminders_done = water_reminders_done + 1 WHERE date = ?',
                (today,),
            )
        connection.commit()
    finally:
        connection.close()


def log_reminder_event(kind: str, message: str) -> None:
    ensure_database()
    connection = sqlite3.connect(DB_PATH)
    try:
        ensure_activity_tables(connection)
        connection.execute(
            'INSERT INTO reminder_events (timestamp, kind, message, completed) VALUES (?, ?, ?, 0)',
            (datetime.utcnow().isoformat(timespec='seconds') + 'Z', kind, message[:500]),
        )
        connection.commit()
    finally:
        connection.close()


def activity_for_scoring() -> dict[str, int]:
    """Inputs for stress scoring from today's activity."""
    data = get_today_activity()
    bursts = min(200, max(0, data['interaction_count'] // 30))
    session_min = max(0, data['screen_seconds'] // 60)
    break_min = max(0, data['break_seconds'] // 60)
    return {
        'activity_bursts': bursts,
        'session_minutes': session_min,
        'break_minutes': break_min,
        'work_seconds': data['work_seconds'],
        'entertainment_seconds': data['entertainment_seconds'],
        'meeting_seconds': data.get('meeting_seconds', 0),
    }


def clear_activity_data() -> int:
    ensure_database()
    connection = sqlite3.connect(DB_PATH)
    try:
        ensure_activity_tables(connection)
        n = 0
        for table in ('daily_activity', 'app_usage', 'reminder_events'):
            cur = connection.execute(f'DELETE FROM {table}')
            n += cur.rowcount
        connection.commit()
        return n
    finally:
        connection.close()


def fetch_activity_history(days: int = 14) -> list[dict[str, Any]]:
    ensure_database()
    since = (datetime.utcnow() - timedelta(days=days)).strftime('%Y-%m-%d')
    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    try:
        ensure_activity_tables(connection)
        rows = connection.execute(
            'SELECT * FROM daily_activity WHERE date >= ? ORDER BY date ASC',
            (since,),
        ).fetchall()
        return [dict(r) for r in rows]
    finally:
        connection.close()
