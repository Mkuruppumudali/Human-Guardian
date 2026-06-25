#!/usr/bin/env python3
"""Smoke test for MediaPipe Tasks capture pipeline."""

import queue
import sys
import time

sys.path.insert(0, 'python-ai')

from app.capture import CaptureWorker
from app.mediapipe_runtime import mediapipe_status, tasks_api_available


def main() -> int:
    status = mediapipe_status()
    print('MediaPipe status:', status)

    q: queue.Queue = queue.Queue()
    worker = CaptureWorker(q, simulate=True)
    worker.start()
    time.sleep(0.6)
    payload = q.get(timeout=3)
    worker.stop()
    assert payload.get('notes', '').startswith('Simulated'), payload
    print('[ok] Simulated capture works')

    if not tasks_api_available():
        print('[skip] Tasks API unavailable — skipping live test')
        return 0

    q2: queue.Queue = queue.Queue()
    worker2 = CaptureWorker(q2, simulate=False, sample_interval=1.0)
    worker2.start()
    print('Downloading models / opening camera (first run may take a minute)...')
    try:
        payload2 = q2.get(timeout=120)
    except queue.Empty:
        worker2.stop()
        print('[fail] Timed out waiting for live frame')
        return 1
    worker2.stop()

    print('Live sample:', {k: payload2.get(k) for k in ('camera_ok', 'blink_rate', 'notes')})
    if payload2.get('camera_ok'):
        print('[ok] Live webcam + MediaPipe Tasks pipeline works')
        return 0
    print('[warn] Live pipeline returned camera_ok=false:', payload2.get('notes'))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
