import time
import queue
import threading
import base64
from datetime import datetime

import cv2
try:
    import mediapipe as mp
    from mediapipe import solutions
except (ImportError, AttributeError) as e:
    mp = None
    solutions = None


class CaptureWorker:
    """Runs webcam capture in a background thread and pushes metric dicts into a queue."""

    EAR_BLINK_THRESHOLD = 0.20
    MOUTH_OPEN_THRESHOLD = 0.55
    YAWN_HOLD_SECONDS = 0.9

    def __init__(
        self,
        out_q: queue.Queue,
        sample_interval: float = 0.8,
        stream_frames: bool = False,
        simulate: bool = False,
    ):
        self.out_q = out_q
        self.sample_interval = sample_interval
        self.stream_frames = stream_frames
        self.simulate = simulate
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None

        self._blink_count_window = 0
        self._window_start = time.time()
        self._last_blink_time = 0.0
        self._yawn_count = 0
        self._yawn_active_since: float | None = None
        self._last_yawn_time = 0.0

        self._eye_buf: list[float] = []
        self._head_buf: list[float] = []
        self._shoulder_buf: list[float] = []
        self._mouth_buf: list[float] = []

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
        vertical = max(1e-6, abs(upper_y - lower_y))
        horizontal = max(1e-6, abs(right_x - left_x))
        return vertical / horizontal

    @staticmethod
    def _mouth_aspect_ratio(upper_y: float, lower_y: float, left_x: float, right_x: float) -> float:
        vertical = max(1e-6, abs(upper_y - lower_y))
        horizontal = max(1e-6, abs(right_x - left_x))
        return vertical / horizontal

    def _avg(self, buf: list[float], new: float, max_len: int = 5) -> float:
        buf.append(new)
        if len(buf) > max_len:
            buf.pop(0)
        return sum(buf) / len(buf)

    def _blinks_per_minute(self) -> int:
        elapsed = time.time() - self._window_start
        if elapsed >= 60.0:
            self._blink_count_window = 0
            self._window_start = time.time()
            elapsed = 0.0
        if elapsed < 1.0:
            return self._blink_count_window
        return int(round(self._blink_count_window * (60.0 / elapsed)))

    def _register_blink(self) -> None:
        now = time.time()
        if now - self._last_blink_time > 0.35:
            self._blink_count_window += 1
            self._last_blink_time = now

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
        target_w = 320
        target_h = int(h * (target_w / w)) if w else h
        small = cv2.resize(frame, (target_w, target_h))
        _, buf = cv2.imencode('.jpg', small, [int(cv2.IMWRITE_JPEG_QUALITY), 70])
        return base64.b64encode(buf.tobytes()).decode('ascii')

    def _emit(self, payload: dict) -> None:
        try:
            self.out_q.put_nowait(payload)
        except queue.Full:
            pass

    def _run_simulated(self) -> None:
        import random

        while not self._stop.is_set():
            payload = {
                'timestamp': datetime.utcnow().isoformat() + 'Z',
                'blink_rate': random.randint(10, 20),
                'eye_closure_ratio': round(random.uniform(18.0, 28.0), 2),
                'head_angle': round(random.uniform(-8.0, 12.0), 2),
                'shoulder_balance': round(random.uniform(-6.0, 6.0), 2),
                'mouth_open_ratio': round(random.uniform(10.0, 30.0), 2),
                'yawn_count': random.randint(0, 1),
                'neck_forward': round(random.uniform(0.0, 8.0), 2),
                'camera_ok': False,
                'notes': 'Simulated capture (no webcam).',
            }
            self._emit(payload)
            time.sleep(self.sample_interval)

    def _run(self) -> None:
        if self.simulate or mp is None or solutions is None:
            self._run_simulated()
            return

        cap = cv2.VideoCapture(0)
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
                        'notes': 'Webcam unavailable. Enable simulated capture in Settings or connect a camera.',
                    }
                )
                time.sleep(self.sample_interval)
            return

        try:
            mp_face = solutions.face_mesh
            mp_pose = solutions.pose
        except (AttributeError, RuntimeError) as e:
            # MediaPipe solutions not available; fall back to simulated
            cap.release()
            self._run_simulated()
            return

        try:
            face_mesh_obj = mp_face.FaceMesh(
                static_image_mode=False, max_num_faces=1, refine_landmarks=True
            )
            pose_obj = mp_pose.Pose(
                static_image_mode=False, model_complexity=1
            )
        except (RuntimeError, AttributeError) as init_err:
            # Initialization failed; fall back to simulated
            cap.release()
            self._run_simulated()
            return

        try:
            with face_mesh_obj as face_mesh, pose_obj as pose:
                while not self._stop.is_set():
                    ret, frame = cap.read()
                    if not ret:
                        break

                    image_rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
                    face_results = face_mesh.process(image_rgb)
                    pose_results = pose.process(image_rgb)

                    eye_closure_ratio = 0.0
                    mouth_open_ratio = 0.0
                    head_angle = 0.0
                    shoulder_balance = 0.0
                    neck_forward = 0.0

                    if face_results.multi_face_landmarks:
                        lm = face_results.multi_face_landmarks[0].landmark
                        try:
                            left_ear = self._eye_aspect_ratio(
                                lm[159].y, lm[145].y, lm[33].x, lm[133].x
                            )
                            right_ear = self._eye_aspect_ratio(
                                lm[386].y, lm[374].y, lm[362].x, lm[263].x
                            )
                            ear = (left_ear + right_ear) / 2.0
                            if ear < self.EAR_BLINK_THRESHOLD:
                                self._register_blink()

                            eye_closure_ratio = ear * 100.0

                            mouth_ratio = self._mouth_aspect_ratio(
                                lm[13].y, lm[14].y, lm[78].x, lm[308].x
                            )
                            mouth_open_ratio = mouth_ratio * 100.0
                            self._register_yawn(mouth_ratio)

                            nose = lm[1]
                            chin = lm[152]
                            forehead = lm[10]
                            head_angle = (nose.x - forehead.x) * 80.0
                            neck_forward = max(0.0, (chin.y - nose.y) * 120.0)
                        except (IndexError, AttributeError):
                            pass

                    if pose_results.pose_landmarks:
                        plm = pose_results.pose_landmarks.landmark
                        try:
                            nose = plm[0]
                            left_sh = plm[11]
                            right_sh = plm[12]
                            mid_sh_x = (left_sh.x + right_sh.x) / 2.0
                            mid_sh_y = (left_sh.y + right_sh.y) / 2.0
                            dx = nose.x - mid_sh_x
                            dy = nose.y - mid_sh_y
                            pose_head = float(dx / (abs(dy) + 1e-6)) * 45.0
                            head_angle = (head_angle + pose_head) / 2.0
                            shoulder_balance = float((left_sh.y - right_sh.y) * 100.0)
                        except (IndexError, AttributeError):
                            pass

                    sm_eye = self._avg(self._eye_buf, eye_closure_ratio)
                    sm_head = self._avg(self._head_buf, head_angle)
                    sm_shoulder = self._avg(self._shoulder_buf, shoulder_balance)
                    sm_mouth = self._avg(self._mouth_buf, mouth_open_ratio)

                    payload = {
                        'timestamp': datetime.utcnow().isoformat() + 'Z',
                        'blink_rate': self._blinks_per_minute(),
                        'eye_closure_ratio': round(sm_eye, 2),
                        'head_angle': round(sm_head, 2),
                        'shoulder_balance': round(sm_shoulder, 2),
                        'mouth_open_ratio': round(sm_mouth, 2),
                        'yawn_count': self._yawn_count,
                        'neck_forward': round(neck_forward, 2),
                        'camera_ok': True,
                        'notes': '',
                    }

                    if self.stream_frames:
                        try:
                            payload['frame_b64'] = self._encode_frame_b64(frame)
                        except Exception:
                            payload['frame_b64'] = None

                    self._emit(payload)
                    time.sleep(self.sample_interval)
        finally:
            cap.release()
