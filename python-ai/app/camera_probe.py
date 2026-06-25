from __future__ import annotations

import sys
import threading
from typing import Any

import cv2

from app.mediapipe_runtime import mediapipe_status, models_ready, tasks_api_available


def _configure_capture(cap: cv2.VideoCapture) -> None:
    """Low-latency capture tuned for live face tracking."""
    cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
    cap.set(cv2.CAP_PROP_FRAME_WIDTH, 640)
    cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 480)
    cap.set(cv2.CAP_PROP_FPS, 30)
    if sys.platform == 'win32':
        cap.set(cv2.CAP_PROP_FOURCC, cv2.VideoWriter_fourcc(*'MJPG'))


def _open_camera(index: int = 0):
    """Open default webcam with a Windows-friendly backend when available."""
    if sys.platform == 'win32' and hasattr(cv2, 'CAP_DSHOW'):
        cap = cv2.VideoCapture(index, cv2.CAP_DSHOW)
        if cap.isOpened():
            _configure_capture(cap)
            return cap
        cap.release()
    cap = cv2.VideoCapture(index)
    if cap.isOpened():
        _configure_capture(cap)
    return cap


class LatestFrameReader:
    """Background thread that always keeps the most recent camera frame."""

    def __init__(self, cap: cv2.VideoCapture) -> None:
        self._cap = cap
        self._lock = threading.Lock()
        self._frame: Any | None = None
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._loop, daemon=True, name='cam-reader')

    def start(self) -> None:
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        self._thread.join(timeout=2.0)

    def _loop(self) -> None:
        while not self._stop.is_set():
            ret, frame = self._cap.read()
            if not ret:
                continue
            with self._lock:
                self._frame = frame

    def read(self) -> tuple[bool, Any | None]:
        with self._lock:
            if self._frame is None:
                return False, None
            return True, self._frame.copy()


def probe_camera() -> dict[str, Any]:
    """Quick check whether Python can read from the default webcam."""
    mp_status = mediapipe_status()
    mediapipe_ok = bool(mp_status.get('tasks_api'))

    if not mediapipe_ok:
        return {
            'available': False,
            'opened': False,
            'reads_frames': False,
            'mediapipe_ok': False,
            'models_ready': False,
            'message': mp_status.get(
                'message',
                'MediaPipe Tasks API is not available. Reinstall: pip install mediapipe opencv-python',
            ),
            'hint': 'Run the Python service with the same interpreter where you installed requirements.',
        }

    cap = _open_camera(0)
    opened = cap.isOpened()
    reads = False
    if opened:
        reads, _frame = cap.read()
    cap.release()

    models_ok = models_ready()

    if opened and reads:
        message = 'Webcam is available to the Python AI service.'
        if models_ok:
            message += ' MediaPipe Face/Pose landmarkers are ready.'
        else:
            message += ' Models will download on first Start Live (~10 MB).'
        hint = (
            'On Windows, allow camera access for Python under '
            'Settings → Privacy & security → Camera → Let desktop apps access your camera.'
        )
    elif opened:
        message = 'Camera opened but could not read a frame. Close other apps using the webcam.'
        hint = 'Close Zoom, Teams, or other apps, then try Start Live again.'
    else:
        message = 'Python cannot open the webcam (camera_ok will stay false).'
        hint = (
            'Windows: Settings → Privacy & security → Camera → turn ON '
            '"Camera access" and "Let desktop apps access your camera". '
            'Then allow Python. The app UI checkbox does not request OS permission — Python does.'
        )

    return {
        'available': opened and reads,
        'opened': opened,
        'reads_frames': reads,
        'mediapipe_ok': mediapipe_ok,
        'models_ready': models_ok,
        'platform': sys.platform,
        'message': message,
        'hint': hint,
    }
