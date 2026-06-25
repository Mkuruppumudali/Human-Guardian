from __future__ import annotations

import time
from typing import Any


class MeetingTracker:
    """Track consecutive meeting minutes and detect meeting fatigue."""

    ALERT_AT_MIN = 90.0

    def __init__(self) -> None:
        self._meeting_since: float | None = None
        self._alerted_at: float = 0.0
        self._consecutive_min: float = 0.0

    def update(
        self,
        category: str,
        tick_seconds: int,
        *,
        now: float | None = None,
    ) -> dict[str, Any]:
        """Update meeting state.

        Args:
            category: window category ('meeting', 'work', 'entertainment', ...)
            tick_seconds: seconds elapsed since last update

        Returns:
            in_meeting: bool
            meeting_minutes: float — consecutive meeting minutes
            meeting_alert: bool — True when fatigue threshold crossed
        """
        now = now if now is not None else time.time()
        alert = False

        if category == 'meeting':
            if self._meeting_since is None:
                self._meeting_since = now - tick_seconds
            self._consecutive_min = (now - self._meeting_since) / 60.0

            if (
                self._consecutive_min >= self.ALERT_AT_MIN
                and (now - self._alerted_at) > (self.ALERT_AT_MIN * 60 * 0.9)
            ):
                alert = True
                self._alerted_at = now
        else:
            # Non-meeting window ends the consecutive streak
            if category in ('break', 'neutral') and self._meeting_since is not None:
                self._meeting_since = None
                self._consecutive_min = 0.0
            elif category in ('work', 'entertainment'):
                self._meeting_since = None
                self._consecutive_min = 0.0

        return {
            'in_meeting': category == 'meeting',
            'meeting_minutes': round(self._consecutive_min, 1),
            'meeting_alert': alert,
        }

    @property
    def consecutive_minutes(self) -> float:
        return self._consecutive_min
