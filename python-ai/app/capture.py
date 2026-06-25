import time
import queue
import threading
import base64
from datetime import datetime

import cv2
from app.camera_probe import LatestFrameReader, _open_camera
from app.movement_monitor import MovementMonitor
from app.mediapipe_runtime import VideoLandmarkers, tasks_api_available
from app.sketch_landmarks import (
    sketch_from_face_landmarks,
    sketch_from_pose_landmarks,
    sketch_simulated,
)
from app.storage import get_setting, set_setting
from app.vision_protection import VisionProtection

class _BlinkTracker:
    """Adaptive eye-aspect-ratio blink detector (open → closed → open).
    
    Improved with better thresholds for detecting real blinks vs partial eye closure.
    Uses exponential smoothing for stable baseline calibration.
    """

    MIN_BLINK_S = 0.05  # Minimum blink duration (ms)
    MAX_BLINK_S = 0.6   # Maximum blink duration (s) - catch slow blinks too
    DEBOUNCE_S = 0.15   # Debounce time between blink detections (tighter for accuracy)
    CALIBRATION_FRAMES = 30  # Number of open-eye frames to calibrate

    def __init__(self) -> None:
        self._baseline: float | None = None
        self._eyes_closed = False
        self._closed_since: float | None = None
        self._last_blink_time = 0.0
        self._blink_count_window = 0
        self._window_start = time.time()
        self._calibration_frames = 0
        self._baseline_sum = 0.0

    def _threshold(self) -> float:
        """Adaptive threshold based on calibrated baseline.
        
        Threshold is 65% of average open-eye EAR for robust blink detection.
        """
        if self._baseline is None:
            return 0.19  # Conservative default
        return max(0.10, self._baseline * 0.65)

    def update(self, ear: float) -> None:
        """Update blink tracker with new eye aspect ratio.
        
        During calibration (first 30 frames), accumulate open-eye readings.
        After calibration, use exponential smoothing with tighter weights.
        """
        # Calibration phase: accumulate open-eye baseline
        if self._baseline is None and self._calibration_frames < self.CALIBRATION_FRAMES:
            self._baseline_sum += ear
            self._calibration_frames += 1
            if self._calibration_frames >= self.CALIBRATION_FRAMES:
                self._baseline = self._baseline_sum / self.CALIBRATION_FRAMES
        # Continuous adaptation: weight new open-eye readings more heavily
        elif self._baseline is not None and ear >= self._threshold():
            self._baseline = 0.88 * self._baseline + 0.12 * ear

        now = time.time()
        closed = ear < self._threshold()

        # Detect blink: transition from open to closed
        if closed and not self._eyes_closed:
            self._closed_since = now
        # Detect blink end: transition from closed to open
        elif not closed and self._eyes_closed and self._closed_since is not None:
            duration = now - self._closed_since
            # Count blink only if duration is physiologically realistic
            if (
                self.MIN_BLINK_S <= duration <= self.MAX_BLINK_S
                and now - self._last_blink_time >= self.DEBOUNCE_S
            ):
                self._blink_count_window += 1
                self._last_blink_time = now
            self._closed_since = None

        self._eyes_closed = closed

    def blinks_per_minute(self) -> int:
        """Return blinks per minute, resetting window every 60 seconds."""
        elapsed = time.time() - self._window_start
        if elapsed >= 60.0:
            self._blink_count_window = 0
            self._window_start = time.time()
            elapsed = 0.0
        if elapsed < 1.0:
            return self._blink_count_window
        return int(round(self._blink_count_window * (60.0 / elapsed)))


class CaptureWorker:
    """Runs webcam capture in a background thread and pushes metric dicts into a queue."""

    MOUTH_OPEN_THRESHOLD = 0.55
    YAWN_HOLD_SECONDS = 0.9
    POSE_EVERY_N_FRAMES = 1
    SKETCH_HOLD_FRAMES = 8

    # MediaPipe face mesh indices (unchanged in Face Landmarker).
    _IDX = {
        'nose': 1,
        'forehead': 10,
        'upper_lip': 13,
        'lower_lip': 14,
        'chin': 152,
        'left_eye_outer': 33,
        'left_eye_inner': 133,
        'left_eye_upper': 159,
        'left_eye_lower': 145,
        'right_eye_outer': 362,
        'right_eye_inner': 263,
        'right_eye_upper': 386,
        'right_eye_lower': 374,
        'mouth_left': 78,
        'mouth_right': 308,
        'left_ear': 234,
        'right_ear': 454,
    }

    def __init__(
        self,
        out_q: queue.Queue,
        sample_interval: float = 0.033,
        stream_frames: bool = False,
        simulate: bool = False,
    ):
        self.out_q = out_q
        self.sample_interval = max(0.02, sample_interval)
        self.stream_frames = stream_frames
        self.simulate = simulate
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None

        self._blink = _BlinkTracker()
        self._movement = MovementMonitor()
        self._vision = VisionProtection()
        self._yawn_count = 0
        self._yawn_active_since: float | None = None
        self._last_yawn_time = 0.0

        self._eye_buf: list[float] = []
        self._head_buf: list[float] = []
        self._shoulder_buf: list[float] = []
        self._mouth_buf: list[float] = []
        self._pitch_buf: list[float] = []
        self._last_pose_sketch: list[list[float]] | None = None
        self._last_face_sketch: dict | None = None

        # Per-session ergonomic calibration (first 90 frames ≈ 3 s)
        self._calib_eye_buf: list[float] = []
        self._calib_neck_buf: list[float] = []
        self._calib_eye_baseline: float = 0.40
        self._calib_neck_baseline: float = 0.0
        self._ergonomic_calibrated: bool = False
        self._missed_face_frames = 0

    def start(self) -> None:
        if self._thread and self._thread.is_alive():
            return
        self._stop.clear()
        self._thread = threading.Thread(target=self._run, daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        if self._thread:
            self._thread.join(timeout=2)

    @staticmethod
    def _eye_aspect_ratio(upper_y: float, lower_y: float, left_x: float, right_x: float) -> float:
        """Calculate eye aspect ratio with enhanced numerical stability.
        
        EAR = (||p2 - p6|| + ||p3 - p5||) / (2 * ||p1 - p4||)
        High EAR = eye open, Low EAR = eye closed
        """
        vertical = max(1e-7, abs(upper_y - lower_y))
        horizontal = max(1e-7, abs(right_x - left_x))
        # Clamp to reasonable range to handle edge cases
        return max(0.01, min(0.8, vertical / horizontal))

    @staticmethod
    def _mouth_aspect_ratio(upper_y: float, lower_y: float, left_x: float, right_x: float) -> float:
        vertical = max(1e-6, abs(upper_y - lower_y))
        horizontal = max(1e-6, abs(right_x - left_x))
        return vertical / horizontal

    @staticmethod
    def _lm_x(landmarks: list, index: int) -> float:
        return float(landmarks[index].x)

    @staticmethod
    def _lm_y(landmarks: list, index: int) -> float:
        return float(landmarks[index].y)

    def _avg(self, buf: list[float], new: float, max_len: int = 3) -> float:
        buf.append(new)
        if len(buf) > max_len:
            buf.pop(0)
        return sum(buf) / len(buf)

    def _register_yawn(self, mouth_open: float) -> None:
        now = time.time()
        if mouth_open >= self.MOUTH_OPEN_THRESHOLD:
            if self._yawn_active_since is None:
                self._yawn_active_since = now
            elif (
                now - self._yawn_active_since >= self.YAWN_HOLD_SECONDS
                and now - self._last_yawn_time > 4.0
            ):
                self._yawn_count += 1
                self._last_yawn_time = now
                self._yawn_active_since = None
        else:
            self._yawn_active_since = None

    def _encode_frame_b64(self, frame) -> str:
        h, w = frame.shape[:2]
        target_w = 360
        target_h = int(h * (target_w / w)) if w else h
        small = cv2.resize(frame, (target_w, target_h))
        _, buf = cv2.imencode('.jpg', small, [int(cv2.IMWRITE_JPEG_QUALITY), 72])
        return base64.b64encode(buf.tobytes()).decode('ascii')

    def _emit(self, payload: dict) -> None:
        try:
            self.out_q.put_nowait(payload)
        except queue.Full:
            pass

    def _sleep_remainder(self, loop_start: float) -> None:
        elapsed = time.time() - loop_start
        time.sleep(max(0.0, self.sample_interval - elapsed))

    def _simulated_movement_vision(self, head: float) -> tuple[dict, dict]:
        import random

        state = random.choice(['sitting', 'sitting', 'standing'])
        sit_sec = random.randint(300, 5400) if state == 'sitting' else 0
        movement = {
            'posture_state': state,
            'sitting_duration_sec': sit_sec,
            'sitting_duration_min': round(sit_sec / 60.0, 1),
            'standing_count': random.randint(0, 4),
            'last_stood_at': None,
            'micro_movement_index': round(random.uniform(0.2, 0.7), 3),
            'movement_score': random.randint(45, 85),
        }
        vision = {
            'face_width_ratio': round(random.uniform(0.95, 1.15), 3),
            'distance_status': random.choice(['ok', 'ok', 'too_close']),
            'brightness': round(random.uniform(70, 160), 1),
            'lighting_status': random.choice(['ok', 'ok', 'low']),
            'focus_duration_sec': random.randint(300, 2400),
            'last_look_away_at': None,
            'calibrated': False,
            'blink_score': random.randint(55, 90),
            'distance_score': random.randint(60, 100),
            'lighting_score': random.randint(50, 100),
            'break_score': random.randint(10, 40),
            'focus_score': random.randint(60, 95),
            'eye_health_score': random.randint(55, 88),
        }
        return movement, vision

    def _run_simulated(self) -> None:
        import random

        while not self._stop.is_set():
            loop_start = time.time()
            head = round(random.uniform(-8.0, 12.0), 2)
            mouth = round(random.uniform(10.0, 30.0), 2)
            movement, vision = self._simulated_movement_vision(head)
            payload = {
                'timestamp': datetime.utcnow().isoformat() + 'Z',
                'blink_rate': random.randint(10, 20),
                'eye_closure_ratio': round(random.uniform(18.0, 28.0), 2),
                'head_angle': head,
                'shoulder_balance': round(random.uniform(-6.0, 6.0), 2),
                'mouth_open_ratio': mouth,
                'yawn_count': random.randint(0, 1),
                'neck_forward': round(random.uniform(0.0, 8.0), 2),
                'head_pitch': round(random.uniform(-5.0, 15.0), 2),
                'camera_ok': False,
                'notes': 'Simulated capture (no webcam).',
                'face_sketch': sketch_simulated(head_angle=head, mouth_open_ratio=mouth),
                'movement': movement,
                'vision': vision,
            }
            self._emit(payload)
            self._sleep_remainder(loop_start)

    def _process_face_landmarks(self, lm: list) -> tuple[float, float, float, float, float]:
        """Returns eye_closure_ratio, mouth_open_ratio, head_angle, neck_forward, head_pitch."""
        idx = self._IDX

        left_ear = self._eye_aspect_ratio(
            self._lm_y(lm, idx['left_eye_upper']),
            self._lm_y(lm, idx['left_eye_lower']),
            self._lm_x(lm, idx['left_eye_outer']),
            self._lm_x(lm, idx['left_eye_inner']),
        )
        right_ear = self._eye_aspect_ratio(
            self._lm_y(lm, idx['right_eye_upper']),
            self._lm_y(lm, idx['right_eye_lower']),
            self._lm_x(lm, idx['right_eye_outer']),
            self._lm_x(lm, idx['right_eye_inner']),
        )
        ear = (left_ear + right_ear) / 2.0
        self._blink.update(ear)
        eye_closure_ratio = ear * 100.0

        mouth_ratio = self._mouth_aspect_ratio(
            self._lm_y(lm, idx['upper_lip']),
            self._lm_y(lm, idx['lower_lip']),
            self._lm_x(lm, idx['mouth_left']),
            self._lm_x(lm, idx['mouth_right']),
        )
        mouth_open_ratio = mouth_ratio * 100.0
        self._register_yawn(mouth_ratio)

        nose_x = self._lm_x(lm, idx['nose'])
        nose_y = self._lm_y(lm, idx['nose'])
        forehead_x = self._lm_x(lm, idx['forehead'])
        forehead_y = self._lm_y(lm, idx['forehead'])
        chin_y = self._lm_y(lm, idx['chin'])
        face_height = max(1e-4, chin_y - forehead_y)

        # Distance-independent head angle (inter-ear normalised)
        inter_ear = max(abs(self._lm_x(lm, idx['left_ear']) - self._lm_x(lm, idx['right_ear'])), 1e-4)
        head_angle = (nose_x - forehead_x) / inter_ear * 50.0

        # Raw metrics used for calibration
        raw_neck = (chin_y - nose_y) / inter_ear          # nose-to-chin / face width

        left_eye_y = (self._lm_y(lm, idx['left_eye_upper']) + self._lm_y(lm, idx['left_eye_lower'])) / 2.0
        right_eye_y = (self._lm_y(lm, idx['right_eye_upper']) + self._lm_y(lm, idx['right_eye_lower'])) / 2.0
        eye_center_y = (left_eye_y + right_eye_y) / 2.0
        raw_eye_ratio = (eye_center_y - forehead_y) / face_height   # eyes relative to face height

        # Auto-calibrate over first 90 frames: learns each user's neutral seated posture
        if not self._ergonomic_calibrated:
            self._calib_eye_buf.append(raw_eye_ratio)
            self._calib_neck_buf.append(raw_neck)
            if len(self._calib_eye_buf) >= 90:
                def _trimmed_mean(arr: list[float]) -> float:
                    s = sorted(arr)
                    n = len(s)
                    return sum(s[n // 4 : 3 * n // 4]) / max(1, n // 2)
                self._calib_eye_baseline = _trimmed_mean(self._calib_eye_buf)
                self._calib_neck_baseline = _trimmed_mean(self._calib_neck_buf)
                self._ergonomic_calibrated = True

        # Calibrated deviations: positive = getting worse than calibrated baseline
        # + = looking DOWN / monitor too low;  - = looking UP / monitor too high
        head_pitch = max(-25.0, min(25.0, (raw_eye_ratio - self._calib_eye_baseline) * 200.0))
        # Neck forward: deviation above baseline (0 when sitting as at calibration)
        neck_forward = max(0.0, (raw_neck - self._calib_neck_baseline) * 50.0)

        return eye_closure_ratio, mouth_open_ratio, head_angle, neck_forward, head_pitch

    def reset_ergonomic_calibration(self) -> None:
        self._calib_eye_buf.clear()
        self._calib_neck_buf.clear()
        self._calib_eye_baseline = 0.40
        self._calib_neck_baseline = 0.0
        self._ergonomic_calibrated = False

    def _process_pose_landmarks(self, plm: list, head_angle: float) -> tuple[float, float]:
        nose_x = self._lm_x(plm, 0)
        nose_y = self._lm_y(plm, 0)
        left_sh_x = self._lm_x(plm, 11)
        left_sh_y = self._lm_y(plm, 11)
        right_sh_x = self._lm_x(plm, 12)
        right_sh_y = self._lm_y(plm, 12)
        mid_sh_x = (left_sh_x + right_sh_x) / 2.0
        mid_sh_y = (left_sh_y + right_sh_y) / 2.0
        dx = nose_x - mid_sh_x
        dy = nose_y - mid_sh_y
        pose_head = float(dx / (abs(dy) + 1e-6)) * 45.0
        head_angle = (head_angle + pose_head) / 2.0
        shoulder_balance = float((left_sh_y - right_sh_y) * 100.0)
        return head_angle, shoulder_balance

    def _resolve_face_sketch(
        self,
        face_sketch: dict | None,
        head_angle: float,
        mouth_open_ratio: float,
    ) -> dict:
        if face_sketch is not None:
            self._last_face_sketch = face_sketch
            self._missed_face_frames = 0
        elif self._last_face_sketch is not None and self._missed_face_frames < self.SKETCH_HOLD_FRAMES:
            self._missed_face_frames += 1
            face_sketch = self._last_face_sketch
        else:
            face_sketch = sketch_simulated(
                head_angle=head_angle,
                mouth_open_ratio=mouth_open_ratio or 20.0,
            )

        if self._last_pose_sketch:
            face_sketch = {**face_sketch, 'pose': self._last_pose_sketch}
        return face_sketch

    def _run(self) -> None:
        if self.simulate or not tasks_api_available():
            self._run_simulated()
            return

        cap = _open_camera(0)
        if not cap.isOpened():
            while not self._stop.is_set():
                self._emit(
                    {
                        'timestamp': datetime.utcnow().isoformat() + 'Z',
                        'blink_rate': 0,
                        'eye_closure_ratio': 0.0,
                        'head_angle': 0.0,
                        'shoulder_balance': 0.0,
                        'mouth_open_ratio': 0.0,
                        'yawn_count': 0,
                        'neck_forward': 0.0,
                        'camera_ok': False,
                        'notes': (
                            'Webcam unavailable for Python. On Windows: Settings → Privacy → Camera → '
                            'allow desktop apps and Python. Or enable simulated capture in Settings.'
                        ),
                    }
                )
                time.sleep(self.sample_interval)
            return

        reader = LatestFrameReader(cap)
        reader.start()
        stream_start = time.perf_counter()
        frame_index = 0

        try:
            with VideoLandmarkers() as landmarkers:
                while not self._stop.is_set():
                    loop_start = time.time()
                    if get_setting('vision_recalibrate', '0') == '1':
                        self._vision.reset_calibration()
                    if get_setting('ergonomic_recalibrate', '0') == '1':
                        self.reset_ergonomic_calibration()
                        set_setting('ergonomic_recalibrate', '0')

                    ret, frame = reader.read()
                    if not ret:
                        time.sleep(0.01)
                        continue

                    timestamp_ms = int((time.perf_counter() - stream_start) * 1000)
                    frame_index += 1
                    run_pose = frame_index % self.POSE_EVERY_N_FRAMES == 0

                    face_sketch: dict | None = None

                    try:
                        face_results, pose_results = landmarkers.detect(
                            frame, timestamp_ms, run_pose=run_pose
                        )
                    except RuntimeError as err:
                        self._emit(
                            {
                                'timestamp': datetime.utcnow().isoformat() + 'Z',
                                'blink_rate': 0,
                                'eye_closure_ratio': 0.0,
                                'head_angle': 0.0,
                                'shoulder_balance': 0.0,
                                'mouth_open_ratio': 0.0,
                                'yawn_count': self._yawn_count,
                                'neck_forward': 0.0,
                                'camera_ok': False,
                                'notes': f'MediaPipe detection error: {err}',
                                'face_sketch': self._last_face_sketch or sketch_simulated(),
                            }
                        )
                        self._sleep_remainder(loop_start)
                        continue

                    eye_closure_ratio = 0.0
                    mouth_open_ratio = 0.0
                    head_angle = 0.0
                    shoulder_balance = 0.0
                    neck_forward = 0.0
                    head_pitch = 0.0
                    face_lm: list | None = None
                    pose_lm: list | None = None

                    if face_results.face_landmarks:
                        try:
                            lm = face_results.face_landmarks[0]
                            face_lm = lm
                            eye_closure_ratio, mouth_open_ratio, head_angle, neck_forward, head_pitch = (
                                self._process_face_landmarks(lm)
                            )
                            face_sketch = sketch_from_face_landmarks(lm)
                        except (IndexError, AttributeError, TypeError):
                            pass

                    if pose_results and pose_results.pose_landmarks:
                        try:
                            plm = pose_results.pose_landmarks[0]
                            pose_lm = plm
                            head_angle, shoulder_balance = self._process_pose_landmarks(
                                plm, head_angle
                            )
                            self._last_pose_sketch = sketch_from_pose_landmarks(plm)
                        except (IndexError, AttributeError, TypeError):
                            pass

                    movement = self._movement.update(pose_lm)
                    vision = self._vision.update(
                        face_lm,
                        frame,
                        blink_rate=self._blink.blinks_per_minute(),
                        head_angle=head_angle,
                    )

                    face_sketch = self._resolve_face_sketch(
                        face_sketch, head_angle, mouth_open_ratio
                    )

                    sm_eye = self._avg(self._eye_buf, eye_closure_ratio)
                    sm_head = self._avg(self._head_buf, head_angle)
                    sm_shoulder = self._avg(self._shoulder_buf, shoulder_balance)
                    sm_mouth = self._avg(self._mouth_buf, mouth_open_ratio)
                    sm_pitch = self._avg(self._pitch_buf, head_pitch)

                    payload = {
                        'timestamp': datetime.utcnow().isoformat() + 'Z',
                        'blink_rate': self._blink.blinks_per_minute(),
                        'eye_closure_ratio': round(sm_eye, 2),
                        'head_angle': round(sm_head, 2),
                        'shoulder_balance': round(sm_shoulder, 2),
                        'mouth_open_ratio': round(sm_mouth, 2),
                        'yawn_count': self._yawn_count,
                        'neck_forward': round(neck_forward, 2),
                        'head_pitch': round(sm_pitch, 2),
                        'ergonomic_calibrated': self._ergonomic_calibrated,
                        'camera_ok': True,
                        'notes': '',
                        'face_sketch': face_sketch,
                        'movement': movement,
                        'vision': vision,
                    }

                    if self.stream_frames:
                        try:
                            payload['frame_b64'] = self._encode_frame_b64(frame)
                        except Exception:
                            payload['frame_b64'] = None

                    self._emit(payload)
                    self._sleep_remainder(loop_start)
        except RuntimeError as err:
            while not self._stop.is_set():
                self._emit(
                    {
                        'timestamp': datetime.utcnow().isoformat() + 'Z',
                        'blink_rate': 0,
                        'eye_closure_ratio': 0.0,
                        'head_angle': 0.0,
                        'shoulder_balance': 0.0,
                        'mouth_open_ratio': 0.0,
                        'yawn_count': 0,
                        'neck_forward': 0.0,
                        'camera_ok': False,
                        'notes': f'MediaPipe setup failed: {err}',
                    }
                )
                time.sleep(self.sample_interval)
            return
        finally:
            reader.stop()
            cap.release()
