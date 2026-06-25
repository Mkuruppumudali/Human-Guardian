from __future__ import annotations

import math
import time
from datetime import datetime
from typing import Any

from app.activity_store import get_activity_hints


def _lm_xy(landmarks: list, index: int) -> tuple[float, float]:
    pt = landmarks[index]
    return float(pt.x), float(pt.y)


def _lm_vis(landmarks: list, index: int) -> float:
    """Return landmark visibility score (0–1), defaulting to 1 if unavailable."""
    v = getattr(landmarks[index], 'visibility', None)
    return float(v) if v is not None else 1.0


def _angle_deg(a: tuple[float, float], b: tuple[float, float], c: tuple[float, float]) -> float:
    """Angle at point b between segments ba and bc."""
    bax, bay = a[0] - b[0], a[1] - b[1]
    bcx, bcy = c[0] - b[0], c[1] - b[1]
    dot = bax * bcx + bay * bcy
    mag = math.hypot(bax, bay) * math.hypot(bcx, bcy)
    if mag < 1e-8:
        return 180.0
    return math.degrees(math.acos(max(-1.0, min(1.0, dot / mag))))


class MovementMonitor:
    """Detect sitting/standing, sitting duration, and movement from pose landmarks.

    Accuracy improvements over v1:
    - Landmark visibility gating: only uses knee/hip landmarks when MediaPipe
      confidence is high enough.  Hidden-under-desk knees are now ignored.
    - Desk-default assumption: when knees are occluded (typical desk setup)
      the current state is preserved rather than guessing from bad data.
    - Temporal smoothing: a 7-frame majority buffer prevents jitter from
      single-frame misclassifications.
    - Micro-movement metric now uses per-frame displacement RMS (velocity)
      instead of position span, making it robust to outlier frames.
    """

    SIT_ANGLE_MAX   = 115.0   # hip angle threshold for sitting
    STAND_ANGLE_MIN = 145.0   # hip angle threshold for standing
    AWAY_AFTER_S    = 8.0
    INPUT_ACTIVE_MAX_IDLE_S = 90
    AWAY_MIN_IDLE_S = 180

    # Temporal smoothing
    _SMOOTH_N  = 7    # history buffer length
    _COMMIT_N  = 5    # votes needed to change state

    # Visibility thresholds — landmarks below these are considered occluded
    _HIP_VIS_MIN  = 0.40
    _KNEE_VIS_MIN = 0.50

    def __init__(self) -> None:
        self._state = 'unknown'
        self._sitting_since: float | None = None
        self._last_pose_at: float | None = None
        self._standing_count = 0
        self._last_stood_at: str | None = None
        self._nose_history: list[tuple[float, float, float]] = []
        self._last_day = datetime.utcnow().strftime('%Y-%m-%d')
        self._longest_sitting_today = 0
        self._detection_source = 'unknown'
        self._pose_buffer: list[str] = []   # raw per-frame classifications

    def _reset_daily_if_needed(self) -> None:
        today = datetime.utcnow().strftime('%Y-%m-%d')
        if today != self._last_day:
            self._standing_count = 0
            self._longest_sitting_today = 0
            self._last_day = today

    def _micro_movement_index(self) -> float:
        """RMS of per-frame nose displacements — velocity, not span.

        More robust than span: a single big movement no longer inflates the
        whole metric.  Returns 0–1 where ~0.8 = active fidgeting.
        """
        if len(self._nose_history) < 6:
            return 0.5
        sq_dists: list[float] = []
        for i in range(1, len(self._nose_history)):
            dx = self._nose_history[i][0] - self._nose_history[i - 1][0]
            dy = self._nose_history[i][1] - self._nose_history[i - 1][1]
            sq_dists.append(dx * dx + dy * dy)
        rms = math.sqrt(sum(sq_dists) / len(sq_dists))
        # Scale: rms ≈ 0.003 → 24 % (calm), 0.012 → 96 % (very active)
        return min(1.0, rms * 80.0)

    def _classify_pose(self, plm: list) -> str:
        """Classify posture from pose landmarks with visibility gating.

        Priority:
        1. Full-body (knees + hips visible) → precise hip-angle algorithm.
        2. Hips only → spine-angle heuristic.
        3. Upper-body only → preserve current state (desk assumption).
        """
        left_hip_vis   = _lm_vis(plm, 23)
        right_hip_vis  = _lm_vis(plm, 24)
        left_knee_vis  = _lm_vis(plm, 25)
        right_knee_vis = _lm_vis(plm, 26)

        hips_ok  = left_hip_vis  >= self._HIP_VIS_MIN and right_hip_vis  >= self._HIP_VIS_MIN
        knees_ok = left_knee_vis >= self._KNEE_VIS_MIN and right_knee_vis >= self._KNEE_VIS_MIN

        left_sh  = _lm_xy(plm, 11)
        right_sh = _lm_xy(plm, 12)
        mid_sh   = ((left_sh[0] + right_sh[0]) / 2, (left_sh[1] + right_sh[1]) / 2)

        if not hips_ok:
            # Only upper body visible — can't reliably determine posture.
            # Keep the current state (likely sitting at a desk).
            return self._state if self._state in ('sitting', 'standing') else 'sitting'

        left_hip  = _lm_xy(plm, 23)
        right_hip = _lm_xy(plm, 24)
        mid_hip   = ((left_hip[0] + right_hip[0]) / 2, (left_hip[1] + right_hip[1]) / 2)
        nose      = _lm_xy(plm, 0)
        torso     = abs(nose[1] - mid_hip[1])

        if knees_ok:
            # Full body — use the reliable hip-angle + torso/thigh ratio method
            left_knee  = _lm_xy(plm, 25)
            right_knee = _lm_xy(plm, 26)
            mid_knee   = ((left_knee[0] + right_knee[0]) / 2, (left_knee[1] + right_knee[1]) / 2)
            thigh      = abs(mid_hip[1] - mid_knee[1])

            left_ang  = _angle_deg(left_sh,  left_hip,  left_knee)
            right_ang = _angle_deg(right_sh, right_hip, right_knee)
            hip_angle = (left_ang + right_ang) / 2.0

            if hip_angle <= self.SIT_ANGLE_MAX and thigh < torso * 0.85:
                return 'sitting'
            if hip_angle >= self.STAND_ANGLE_MIN or thigh >= torso * 0.95:
                return 'standing'
            return 'sitting' if thigh < torso * 0.55 else 'standing'

        else:
            # Hips visible but knees occluded (e.g. below desk).
            # Use shoulder-to-hip spine vector to infer standing.
            # When standing: spine is near-vertical — large y-gap, small x-gap.
            # When sitting at desk: hips are typically near the bottom of frame.
            hip_y = mid_hip[1]   # normalised (0=top, 1=bottom)
            sh_y  = mid_sh[1]

            # Shoulder-to-hip vertical span relative to the shoulder width
            sh_width = abs(left_sh[0] - right_sh[0]) + 1e-4
            spine_vertical = (hip_y - sh_y) / sh_width

            # When clearly standing the spine vertical is larger (shoulders and
            # hips further apart in the image) because the body fills more of
            # the frame vertically.
            if spine_vertical > 1.8:
                return 'standing'
            if spine_vertical < 0.6:
                # Hips very close to shoulders in image → unusual; keep state
                return self._state if self._state in ('sitting', 'standing') else 'sitting'
            # Moderate spine span — use hip y-position as tiebreaker
            # (sitting people have hips low in frame for a desk-level camera)
            return 'sitting' if hip_y >= 0.55 else 'standing'

    def _smoothed_pose(self, raw: str) -> str:
        """Majority vote over the last _SMOOTH_N frames.

        Requires _COMMIT_N consistent votes to switch state. This prevents
        single-frame noise from flipping sitting ↔ standing.
        """
        self._pose_buffer.append(raw)
        if len(self._pose_buffer) > self._SMOOTH_N:
            self._pose_buffer.pop(0)
        counts = {s: self._pose_buffer.count(s) for s in set(self._pose_buffer)}
        best = max(counts, key=lambda s: counts[s])
        if counts[best] >= self._COMMIT_N:
            return best
        return self._state if self._state in ('sitting', 'standing') else raw

    def _input_active(self) -> bool:
        hints = get_activity_hints()
        idle = int(hints.get('system_idle_sec', 999))
        updated_at = float(hints.get('updated_at', 0))
        if updated_at <= 0 or time.time() - updated_at > 120:
            return False
        return idle < self.INPUT_ACTIVE_MAX_IDLE_S

    def _likely_away(self) -> bool:
        hints = get_activity_hints()
        idle = int(hints.get('system_idle_sec', 0))
        updated_at = float(hints.get('updated_at', 0))
        if updated_at <= 0 or time.time() - updated_at > 120:
            return False
        return idle >= self.AWAY_MIN_IDLE_S

    def _track_longest_sitting(self) -> None:
        sit_sec = self.sitting_duration_sec()
        if sit_sec > self._longest_sitting_today:
            self._longest_sitting_today = sit_sec

    def _infer_sitting_from_input(self, now: float) -> None:
        if self._sitting_since is None:
            anchor = self._last_pose_at or now
            self._sitting_since = anchor
        self._state = 'sitting'
        self._detection_source = 'input_inferred'

    def update(self, pose_landmarks: list | None, *, now: float | None = None) -> dict[str, Any]:
        self._reset_daily_if_needed()
        now = now if now is not None else time.time()

        if pose_landmarks is None:
            if self._last_pose_at and now - self._last_pose_at > self.AWAY_AFTER_S:
                if self._likely_away():
                    if self._state != 'away':
                        self._state = 'away'
                        self._sitting_since = None
                    self._detection_source = 'away'
                elif self._input_active():
                    self._infer_sitting_from_input(now)
                else:
                    if self._state != 'away':
                        self._state = 'away'
                        self._sitting_since = None
                    self._detection_source = 'away'
            self._track_longest_sitting()
            return self.metrics()

        self._last_pose_at = now
        nose = _lm_xy(pose_landmarks, 0)
        self._nose_history.append((nose[0], nose[1], now))
        self._nose_history = [p for p in self._nose_history if now - p[2] <= 30.0]

        raw      = self._classify_pose(pose_landmarks)
        detected = self._smoothed_pose(raw)
        prev     = self._state

        if detected == 'standing':
            if prev == 'sitting':
                self._standing_count += 1
                self._last_stood_at = datetime.utcnow().isoformat(timespec='seconds') + 'Z'
            self._state = 'standing'
            self._sitting_since = None
            self._detection_source = 'camera'
        elif detected == 'sitting':
            if prev != 'sitting':
                self._sitting_since = now
            self._state = 'sitting'
            self._detection_source = 'camera'
        else:
            self._state = detected
            self._detection_source = 'camera'

        self._track_longest_sitting()
        return self.metrics()

    def sitting_duration_sec(self) -> int:
        if self._state != 'sitting' or self._sitting_since is None:
            return 0
        return int(time.time() - self._sitting_since)

    def movement_score(self, break_minutes: int = 0) -> int:
        sit_min = self.sitting_duration_sec() / 60.0
        micro   = self._micro_movement_index()
        score   = 100.0
        score  -= min(45.0, sit_min * 0.55)
        score  += min(25.0, self._standing_count * 6.0)
        score  += micro * 20.0
        score  += min(15.0, break_minutes * 2.0)
        if self._state == 'away':
            score += 5.0
        if self._detection_source == 'input_inferred':
            score -= 3.0
        return int(max(0, min(100, round(score))))

    def metrics(self, break_minutes: int = 0) -> dict[str, Any]:
        sit_sec = self.sitting_duration_sec()
        micro   = round(self._micro_movement_index(), 3)
        hints   = get_activity_hints()
        return {
            'posture_state':              self._state,
            'sitting_duration_sec':       sit_sec,
            'sitting_duration_min':       round(sit_sec / 60.0, 1),
            'longest_sitting_session_sec': self._longest_sitting_today,
            'longest_sitting_session_min': round(self._longest_sitting_today / 60.0, 1),
            'standing_count':             self._standing_count,
            'last_stood_at':              self._last_stood_at,
            'micro_movement_index':       micro,
            'movement_score':             self.movement_score(break_minutes),
            'detection_source':           self._detection_source,
            'input_active':               self._input_active(),
            'system_idle_sec':            int(hints.get('system_idle_sec', 0)),
        }


def enrich_movement_metrics(
    data: dict[str, Any],
    break_minutes: int,
    *,
    posture_score: int | None = None,
) -> dict[str, Any]:
    """Recompute movement score when break minutes and posture are known."""
    sit_min = float(data.get('sitting_duration_sec', 0)) / 60.0
    micro   = float(data.get('micro_movement_index', 0))
    stands  = int(data.get('standing_count', 0))
    state   = str(data.get('posture_state', 'unknown'))
    source  = str(data.get('detection_source', 'unknown'))
    score   = 100.0
    score  -= min(45.0, sit_min * 0.55)
    score  += min(25.0, stands * 6.0)
    score  += micro * 20.0
    score  += min(15.0, break_minutes * 2.0)
    if state == 'away':
        score += 5.0
    if source == 'input_inferred':
        score -= 3.0
    if posture_score is not None:
        score -= min(12.0, max(0, posture_score - 40) * 0.2)
    out = {**data, 'movement_score': int(max(0, min(100, round(score))))}
    if posture_score is not None:
        out['posture_score'] = posture_score
    return out
