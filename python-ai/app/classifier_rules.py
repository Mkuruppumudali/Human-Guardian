from __future__ import annotations

import sqlite3
from datetime import datetime
from typing import Any

from .storage import DB_PATH, ensure_database

VALID_CATEGORIES = frozenset({'work', 'entertainment', 'break', 'neutral'})


def _ensure_rules_table(connection: sqlite3.Connection) -> None:
    connection.execute(
        '''
        CREATE TABLE IF NOT EXISTS classifier_rules (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            pattern TEXT NOT NULL,
            category TEXT NOT NULL,
            created_at TEXT NOT NULL
        )
        '''
    )


def list_rules() -> list[dict[str, Any]]:
    ensure_database()
    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    try:
        _ensure_rules_table(connection)
        rows = connection.execute(
            'SELECT id, pattern, category, created_at FROM classifier_rules ORDER BY id ASC'
        ).fetchall()
        return [dict(row) for row in rows]
    finally:
        connection.close()


def add_rule(pattern: str, category: str) -> dict[str, Any]:
    cleaned = pattern.strip()[:200]
    if not cleaned:
        raise ValueError('pattern required')
    cat = category.strip().lower()
    if cat not in VALID_CATEGORIES:
        raise ValueError('invalid category')
    ensure_database()
    now = datetime.utcnow().isoformat(timespec='seconds') + 'Z'
    connection = sqlite3.connect(DB_PATH)
    try:
        _ensure_rules_table(connection)
        cur = connection.execute(
            'INSERT INTO classifier_rules (pattern, category, created_at) VALUES (?, ?, ?)',
            (cleaned, cat, now),
        )
        connection.commit()
        rule_id = int(cur.lastrowid)
        return {'id': rule_id, 'pattern': cleaned, 'category': cat, 'created_at': now}
    finally:
        connection.close()


def delete_rule(rule_id: int) -> bool:
    ensure_database()
    connection = sqlite3.connect(DB_PATH)
    try:
        _ensure_rules_table(connection)
        cur = connection.execute('DELETE FROM classifier_rules WHERE id = ?', (rule_id,))
        connection.commit()
        return cur.rowcount > 0
    finally:
        connection.close()


def match_user_category(title: str) -> str | None:
    """First matching user rule wins (oldest rules first = higher priority)."""
    if not title or not title.strip():
        return None
    lower = title.lower().strip()
    for rule in list_rules():
        pattern = str(rule.get('pattern', '')).lower().strip()
        if pattern and pattern in lower:
            return str(rule['category'])
    return None
