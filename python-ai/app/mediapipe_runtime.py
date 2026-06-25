from __future__ import annotations

import threading
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

MODELS_DIR = Path(__file__).resolve().parent.parent / 'models'

FACE_MODEL_URL = (
    'https://storage.googleapis.com/mediapipe-models/face_landmarker/'
    'face_landmarker/float16/1/face_landmarker.task'
)
POSE_MODEL_URL = (
    'https://storage.googleapis.com/mediapipe-models/pose_landmarker/'
    'pose_landmarker_lite/float16/1/pose_landmarker_lite.task'
)

FACE_MODEL_FILE = 'face_landmarker.task'
POSE_MODEL_FILE = 'pose_landmarker_lite.task'

# Balance speed vs landmark accuracy for live tracking.
INFERENCE_MAX_WIDTH = 640


def tasks_api_available() -> bool:
    """True when MediaPipe Tasks vision API is importable (0.10+)."""
    try:
        from mediapipe.tasks.python.vision import FaceLandmarker  # noqa: F401
        from mediapipe.tasks.python.vision import PoseLandmarker  # noqa: F401
        from mediapipe.tasks.python.vision.core import image  # noqa: F401

        return True
    except (ImportError, AttributeError):
        return False


def model_paths() -> dict[str, Path]:
    return {
        'face': MODELS_DIR / FACE_MODEL_FILE,
        'pose': MODELS_DIR / POSE_MODEL_FILE,
    }


def models_ready() -> bool:
    paths = model_paths()
    return paths['face'].is_file() and paths['pose'].is_file()


_download_lock = threading.Lock()
_download_thread: threading.Thread | None = None
_download_state: dict[str, Any] = {
    'status': 'idle',
    'ready': False,
    'percent': 0,
    'current_file': '',
    'error': '',
}


def get_models_download_state() -> dict[str, Any]:
    with _download_lock:
        state = dict(_download_state)
    state['ready'] = models_ready()
    state['tasks_api'] = tasks_api_available()
    state['models_dir'] = str(MODELS_DIR)
    if state['ready'] and state['status'] != 'downloading':
        state['status'] = 'ready'
        state['percent'] = 100
    return state


def start_models_download() -> dict[str, Any]:
    """Kick off background download when models are missing."""
    if models_ready():
        with _download_lock:
            _download_state.update(
                {'status': 'ready', 'ready': True, 'percent': 100, 'current_file': '', 'error': ''}
            )
        return get_models_download_state()

    global _download_thread
    with _download_lock:
        if _download_state.get('status') == 'downloading' and _download_thread and _download_thread.is_alive():
            return get_models_download_state()
        _download_state.update(
            {'status': 'downloading', 'ready': False, 'percent': 0, 'current_file': '', 'error': ''}
        )

    def _worker() -> None:
        try:
            ensure_models(track_progress=True)
            with _download_lock:
                _download_state.update(
                    {'status': 'ready', 'ready': True, 'percent': 100, 'current_file': '', 'error': ''}
                )
        except Exception as exc:  # noqa: BLE001 — surface to UI
            with _download_lock:
                _download_state.update(
                    {'status': 'error', 'ready': models_ready(), 'error': str(exc)}
                )

    _download_thread = threading.Thread(target=_worker, daemon=True, name='mp-models-download')
    _download_thread.start()
    return get_models_download_state()


def ensure_models(*, track_progress: bool = False) -> tuple[Path, Path]:
    """Download bundled .task models on first use."""
    face_path = MODELS_DIR / FACE_MODEL_FILE
    pose_path = MODELS_DIR / POSE_MODEL_FILE
    if not face_path.is_file() or face_path.stat().st_size < 1000:
        _download_model(FACE_MODEL_URL, face_path, label=FACE_MODEL_FILE, track_progress=track_progress)
    if not pose_path.is_file() or pose_path.stat().st_size < 1000:
        _download_model(POSE_MODEL_URL, pose_path, label=POSE_MODEL_FILE, track_progress=track_progress)
    return face_path, pose_path


def _set_download_progress(label: str, percent: int) -> None:
    with _download_lock:
        _download_state['status'] = 'downloading'
        _download_state['current_file'] = label
        _download_state['percent'] = max(0, min(99, percent))


def _download_model(
    url: str,
    dest: Path,
    *,
    label: str = '',
    track_progress: bool = False,
) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix('.tmp')
    file_label = label or dest.name

    def reporthook(block_num: int, block_size: int, total_size: int) -> None:
        if not track_progress or total_size <= 0:
            return
        downloaded = block_num * block_size
        percent = int(downloaded * 100 / total_size)
        _set_download_progress(file_label, percent)

    try:
        if track_progress:
            _set_download_progress(file_label, 0)
        urllib.request.urlretrieve(url, tmp, reporthook=reporthook if track_progress else None)
        tmp.replace(dest)
        if track_progress:
            _set_download_progress(file_label, 100)
    except urllib.error.URLError as e:
        if tmp.exists():
            tmp.unlink(missing_ok=True)
        raise RuntimeError(f'Failed to download MediaPipe model to {dest}: {e}') from e


def mediapipe_status() -> dict[str, Any]:
    """Diagnostics for /camera/status and logging."""
    status: dict[str, Any] = {
        'tasks_api': tasks_api_available(),
        'models_ready': models_ready(),
        'models_dir': str(MODELS_DIR),
    }
    if not status['tasks_api']:
        status['message'] = (
            'MediaPipe Tasks API is not available. Install: pip install mediapipe opencv-python'
        )
        return status
    if not status['models_ready']:
        status['message'] = (
            'MediaPipe models are not cached yet; they download automatically on first Start Live.'
        )
    else:
        status['message'] = 'MediaPipe Tasks API and models are ready.'
    return status


class VideoLandmarkers:
    """Face + pose landmarkers for webcam video mode."""

    def __init__(self) -> None:
        self._face = None
        self._pose = None

    def __enter__(self) -> VideoLandmarkers:
        from mediapipe.tasks.python.core import base_options as base_options_lib
        from mediapipe.tasks.python.vision import FaceLandmarker, FaceLandmarkerOptions
        from mediapipe.tasks.python.vision import PoseLandmarker, PoseLandmarkerOptions
        from mediapipe.tasks.python.vision.core import vision_task_running_mode as running_mode

        face_path, pose_path = ensure_models()
        video_mode = running_mode.VisionTaskRunningMode.VIDEO

        face_options = FaceLandmarkerOptions(
            base_options=base_options_lib.BaseOptions(model_asset_path=str(face_path)),
            running_mode=video_mode,
            num_faces=1,
            min_face_detection_confidence=0.6,
            min_face_presence_confidence=0.6,
            min_tracking_confidence=0.7,
        )
        pose_options = PoseLandmarkerOptions(
            base_options=base_options_lib.BaseOptions(model_asset_path=str(pose_path)),
            running_mode=video_mode,
            num_poses=1,
            min_pose_detection_confidence=0.6,
            min_pose_presence_confidence=0.6,
            min_tracking_confidence=0.7,
        )
        self._face = FaceLandmarker.create_from_options(face_options)
        self._pose = PoseLandmarker.create_from_options(pose_options)
        return self

    def __exit__(self, *args: object) -> None:
        if self._face is not None:
            self._face.close()
            self._face = None
        if self._pose is not None:
            self._pose.close()
            self._pose = None

    def detect(
        self,
        frame_bgr: Any,
        timestamp_ms: int,
        *,
        run_pose: bool = True,
    ) -> tuple[Any, Any | None]:
        import cv2
        import numpy as np
        from mediapipe.tasks.python.vision.core import image as mp_image_lib

        h, w = frame_bgr.shape[:2]
        if w > INFERENCE_MAX_WIDTH:
            scale = INFERENCE_MAX_WIDTH / float(w)
            frame_bgr = cv2.resize(
                frame_bgr,
                (INFERENCE_MAX_WIDTH, max(1, int(h * scale))),
                interpolation=cv2.INTER_LINEAR,
            )

        rgb = frame_bgr[:, :, ::-1]
        if not rgb.flags['C_CONTIGUOUS']:
            rgb = np.ascontiguousarray(rgb)
        mp_image = mp_image_lib.Image(mp_image_lib.ImageFormat.SRGB, rgb)
        face_result = self._face.detect_for_video(mp_image, timestamp_ms)
        pose_result = None
        if run_pose:
            pose_result = self._pose.detect_for_video(mp_image, timestamp_ms)
        return face_result, pose_result
