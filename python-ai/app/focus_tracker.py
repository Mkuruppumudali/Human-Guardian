from __future__ import annotations

import time
from typing import Any


class FocusTracker:
    """Track uninterrupted deep-focus streaks.

    A streak starts when the user is actively in a single work-category
    window without idle gaps longer than IDLE_BREAK_S. It resets on a
    meaningful app switch (between two non-empty, different work windows)
    or on extended idle.
    """

    IDLE_BREAK_S = 90
    ALERT_AT_MIN = 45.0

    def __init__(self) -> None:
        self._focus_since: float | None = None
        self._last_app: str = ''
        self._alerted_at: float = 0.0
        self._current_streak_min: float = 0.0

    def update(
        self,
        system_idle_sec: int,
        active_window: str,
        category: str,
        *,
        now: float | None = None,
    ) -> dict[str, Any]:
        """Update focus state; returns focus metrics.

        Returns:
            focus_streak_min: float — minutes of current uninterrupted focus
            focus_alert: bool — True once per streak that hits ALERT_AT_MIN
            focus_state: 'focusing' | 'idle' | 'distracted'
        """
        now = now if now is not None else time.time()
        alert = False

        # Extended idle breaks focus
        if system_idle_sec >= self.IDLE_BREAK_S:
            self._focus_since = None
            self._last_app = ''
            self._current_streak_min = 0.0
            return {'focus_streak_min': 0.0, 'focus_alert': False, 'focus_state': 'idle'}

        # App switch to a different non-empty window resets streak
        app_changed = (
            active_window
            and self._last_app
            and active_window != self._last_app
        )
        if app_changed:
            self._focus_since = None
            self._alerted_at = 0.0
            self._current_streak_min = 0.0

        # Only track focus on work or neutral (not entertainment / break)
        if category in ('entertainment', 'break'):
            self._focus_since = None
            self._last_app = active_window
            self._current_streak_min = 0.0
            return {'focus_streak_min': 0.0, 'focus_alert': False, 'focus_state': 'distracted'}

        if active_window:
            self._last_app = active_window

        # Start or continue a streak
        if self._focus_since is None and active_window:
            self._focus_since = now

        streak_min = 0.0
        if self._focus_since is not None:
            streak_min = (now - self._focus_since) / 60.0

        self._current_streak_min = streak_min

        # Fire alert once per streak threshold crossing
        if streak_min >= self.ALERT_AT_MIN and (now - self._alerted_at) > (self.ALERT_AT_MIN * 60 * 0.9):
            alert = True
            self._alerted_at = now

        return {
            'focus_streak_min': round(streak_min, 1),
            'focus_alert': alert,
            'focus_state': 'focusing' if streak_min > 0 else 'idle',
        }

    @property
    def current_streak_min(self) -> float:
        return self._current_streak_min
