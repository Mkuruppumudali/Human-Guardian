from __future__ import annotations

from .storage import fetch_baseline_averages


def get_user_baseline() -> dict[str, float]:
    """Rolling averages from local history (up to 7 days of snapshots)."""
    return fetch_baseline_averages(days=7)
