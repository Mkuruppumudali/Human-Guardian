from __future__ import annotations

import time
from typing import Any

import cv2
import numpy as np

from app.storage import get_setting, set_setting


def request_vision_recalibration() -> None:
    set_setting('vision_recalibrate', '1')
    set_setting('face_width_baseline', '')


class VisionProtection:
    """Screen distance, lighting, focus streak, and composite eye health score."""

    TOO_CLOSE_RATIO = 1.22
    CLOSE_LIGHT_RATIO = 1.10
    FAR_LIGHT_RATIO = 0.88
    LOW_LIGHT = 55.0
    HIGH_LIGHT = 210.0
    FOCUS_STREAK_S = 20 * 60

    def __init__(self) -> None:
        self._baseline_width: float | None = None
        self._calibration_samples: list[float] = []
        self._focus_since: float | None = None
        self._last_look_away_at: str | None = None
        self._head_center_history: list[tuple[float, float, float]] = []
        self._brightness_ema: float | None = None  # exponential moving average of ambient brightness

    def _load_baseline(self) -> None:
        if self._baseline_width is not None:
            return
        raw = get_setting('face_width_baseline', '')
        if raw:
            try:
                self._baseline_width = float(raw)
            except ValueError:
                pass

    def _face_width_norm(self, lm: list) -> float:
        left = lm[234]
        right = lm[454]
        return abs(float(right.x) - float(left.x))

    def _face_brightness(self, frame_bgr: Any, lm: list) -> float:
        h, w = frame_bgr.shape[:2]
        xs = [int(float(lm[i].x) * w) for i in (234, 454, 1, 152)]
        ys = [int(float(lm[i].y) * h) for i in (234, 454, 1, 152)]
        x0 = max(0, min(xs) - 8)
        x1 = min(w, max(xs) + 8)
        y0 = max(0, min(ys) - 8)
        y1 = min(h, max(ys) + 8)
        if x1 <= x0 or y1 <= y0:
            return float(np.mean(cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2GRAY)))
        roi = frame_bgr[y0:y1, x0:x1]
        gray = cv2.cvtColor(roi, cv2.COLOR_BGR2GRAY)
        return float(np.mean(gray))

    def calibrate(self, face_width: float) -> None:
        self._baseline_width = face_width
        set_setting('face_width_baseline', f'{face_width:.6f}')

    def reset_calibration(self) -> None:
        self._baseline_width = None
        self._calibration_samples = []
        set_setting('face_width_baseline', '')
        set_setting('vision_recalibrate', '0')

    def update(
        self,
        face_landmarks: list | None,
        frame_bgr: Any | None,
        *,
        blink_rate: int = 0,
        head_angle: float = 0.0,
        now: float | None = None,
    ) -> dict[str, Any]:
        self._load_baseline()
        now = now if now is not None else time.time()

        if face_landmarks is None:
            return self.metrics(blink_rate=blink_rate, break_minutes=0)

        width = self._face_width_norm(face_landmarks)
        if self._baseline_width is None:
            self._calibration_samples.append(width)
            if len(self._calibration_samples) >= 45:
                self._baseline_width = sum(self._calibration_samples) / len(self._calibration_samples)
                set_setting('face_width_baseline', f'{self._baseline_width:.6f}')
        elif len(self._calibration_samples) < 45 and width > 0:
            self._calibration_samples.append(width)

        nose_x = float(face_landmarks[1].x)
        self._head_center_history.append((nose_x, head_angle, now))
        self._head_center_history = [p for p in self._head_center_history if now - p[2] <= 120.0]

        if abs(head_angle) > 12.0:
            self._last_look_away_at = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())
            self._focus_since = None
        elif self._focus_since is None:
            self._focus_since = now

        brightness = 128.0
        if frame_bgr is not None:
            try:
                brightness = self._face_brightness(frame_bgr, face_landmarks)
            except Exception:
                pass

        # Exponential moving average (α=0.15) — smooths flicker across frames
        if self._brightness_ema is None:
            self._brightness_ema = brightness
        else:
            self._brightness_ema = 0.85 * self._brightness_ema + 0.15 * brightness

        ratio = width / self._baseline_width if self._baseline_width else 1.0
        if ratio >= self.TOO_CLOSE_RATIO:
            distance_status = 'too_close'
        elif ratio >= self.CLOSE_LIGHT_RATIO:
            distance_status = 'close_light'
        elif ratio <= 0.78:
            distance_status = 'too_far'
        elif ratio <= self.FAR_LIGHT_RATIO:
            distance_status = 'far_light'
        else:
            distance_status = 'ok'

        if brightness < self.LOW_LIGHT:
            lighting_status = 'low'
        elif brightness > self.HIGH_LIGHT:
            lighting_status = 'bright'
        else:
            lighting_status = 'ok'

        focus_sec = int(now - self._focus_since) if self._focus_since else 0

        recommended_brightness = self._ambient_to_screen_brightness(self._brightness_ema or brightness)

        return {
            'face_width_ratio': round(ratio, 3),
            'distance_status': distance_status,
            'brightness': round(brightness, 1),
            'brightness_smoothed': round(self._brightness_ema or brightness, 1),
            'recommended_screen_brightness': recommended_brightness,
            'lighting_status': lighting_status,
            'focus_duration_sec': focus_sec,
            'last_look_away_at': self._last_look_away_at,
            'calibrated': self._baseline_width is not None,
            **self.scores(
                blink_rate=blink_rate,
                distance_status=distance_status,
                lighting_status=lighting_status,
                focus_sec=focus_sec,
                break_minutes=0,
            ),
        }

    def scores(
        self,
        *,
        blink_rate: int,
        distance_status: str,
        lighting_status: str,
        focus_sec: int,
        break_minutes: int,
    ) -> dict[str, int]:
        blink_score = min(100, max(0, int((blink_rate / 18.0) * 100))) if blink_rate else 40
        if blink_rate < 8:
            blink_score = max(0, blink_rate * 8)

        distance_score = {'ok': 100, 'close_light': 70, 'too_close': 35, 'far_light': 85, 'too_far': 70}.get(distance_status, 80)
        lighting_score = {'ok': 100, 'low': 30, 'bright': 75}.get(lighting_status, 80)

        break_score = min(100, break_minutes * 12)
        focus_penalty = min(35, max(0, (focus_sec - self.FOCUS_STREAK_S) // 60) * 5)
        focus_score = max(0, 100 - focus_penalty)

        eye_health_score = int(
            round(
                blink_score * 0.30
                + distance_score * 0.25
                + lighting_score * 0.20
                + break_score * 0.10
                + focus_score * 0.15
            )
        )
        return {
            'blink_score': blink_score,
            'distance_score': distance_score,
            'lighting_score': lighting_score,
            'break_score': break_score,
            'focus_score': focus_score,
            'eye_health_score': max(0, min(100, eye_health_score)),
        }

    @staticmethod
    def _ambient_to_screen_brightness(ambient: float) -> int:
        """Map smoothed ambient light (0-255) to recommended screen brightness (10-100).

        Bright room → high screen brightness (match environment to avoid strain).
        Dark room → low screen brightness (avoid glare in the dark).
        Uses linear interpolation between key anchor points.
        """
        anchors = [(0, 10), (20, 18), (50, 28), (80, 42), (110, 58), (145, 72), (180, 84), (210, 93), (255, 100)]
        a = float(max(0.0, min(255.0, ambient)))
        for i in range(len(anchors) - 1):
            x0, y0 = anchors[i]
            x1, y1 = anchors[i + 1]
            if x0 <= a <= x1:
                t = (a - x0) / (x1 - x0)
                return round(y0 + t * (y1 - y0))
        return anchors[-1][1]

    @staticmethod
    def recommend_color_warmth(
        ambient_brightness: float,
        hour: int,
        fatigue_score: int,
    ) -> int:
        """Return a 0-100 warmth level (0=cool/neutral, 100=max amber).

        Factors: evening/night hours → high warmth to cut blue light;
        dark room → moderate warmth to reduce glare contrast;
        high fatigue → extra warmth to ease strained eyes.
        """
        # Base warmth: gentle protective filter always active during screen time
        warmth = 30
        if hour >= 22 or hour < 5:
            warmth += 55
        elif hour >= 20:
            warmth += 38
        elif hour >= 18:
            warmth += 18
        if ambient_brightness < 40:
            warmth += 18
        elif ambient_brightness < 70:
            warmth += 8
        if fatigue_score < 35:
            warmth += 22
        elif fatigue_score < 55:
            warmth += 10
        return min(100, warmth)

    @staticmethod
    def enrich_payload(data: dict[str, Any], *, blink_rate: int, break_minutes: int) -> dict[str, Any]:
        focus_sec = int(data.get('focus_duration_sec', 0))
        scores = VisionProtection().scores(
            blink_rate=blink_rate,
            distance_status=str(data.get('distance_status', 'ok')),
            lighting_status=str(data.get('lighting_status', 'ok')),
            focus_sec=focus_sec,
            break_minutes=break_minutes,
        )
        return {**data, **scores}

    def metrics(self, *, blink_rate: int = 0, break_minutes: int = 0) -> dict[str, Any]:
        self._load_baseline()
        focus_sec = int(time.time() - self._focus_since) if self._focus_since else 0
        return {
            'face_width_ratio': 1.0,
            'distance_status': 'unknown',
            'brightness': 0.0,
            'lighting_status': 'unknown',
            'focus_duration_sec': focus_sec,
            'last_look_away_at': self._last_look_away_at,
            'calibrated': self._baseline_width is not None,
            **self.scores(
                blink_rate=blink_rate,
                distance_status='ok',
                lighting_status='ok',
                focus_sec=focus_sec,
                break_minutes=break_minutes,
            ),
        }
