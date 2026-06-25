from __future__ import annotations

import json
import math
import time
from functools import lru_cache
from pathlib import Path
from typing import Any

# MediaPipe face mesh indices for UI sketch (normalized 0–1).
FACE_OVAL = (
    10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377,
    152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
)
LEFT_EYE = (33, 133, 160, 159, 158, 157, 173, 144, 145, 153)
RIGHT_EYE = (362, 263, 387, 386, 385, 384, 398, 373, 374, 380)
LIPS = (
    61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95,
)

_NEUTRAL_MESH_PATH = Path(__file__).resolve().parent.parent / 'data' / 'neutral_face_mesh.json'


@lru_cache(maxsize=1)
def _neutral_mesh_template() -> list[list[float]]:
    if _NEUTRAL_MESH_PATH.is_file():
        return json.loads(_NEUTRAL_MESH_PATH.read_text(encoding='utf-8'))
    return [[0.5, 0.52] for _ in range(478)]


def _mesh_from_landmarks(landmarks: list) -> list[list[float]]:
    return [[round(float(pt.x), 4), round(float(pt.y), 4)] for pt in landmarks]


def sketch_from_face_landmarks(landmarks: list) -> dict[str, Any]:
    return {'mesh': _mesh_from_landmarks(landmarks)}


def sketch_from_pose_landmarks(landmarks: list) -> list[list[float]]:
    return [
        [round(float(landmarks[0].x), 4), round(float(landmarks[0].y), 4)],
        [round(float(landmarks[11].x), 4), round(float(landmarks[11].y), 4)],
        [round(float(landmarks[12].x), 4), round(float(landmarks[12].y), 4)],
    ]


def sketch_simulated(head_angle: float = 0.0, mouth_open_ratio: float = 20.0) -> dict[str, Any]:
    """Animated placeholder mesh when camera or models are unavailable."""
    t = time.time()
    cx = 0.5 + math.sin(t * 1.4) * 0.03 + head_angle * 0.002
    cy = 0.52 + math.cos(t * 1.1) * 0.02
    mouth_shift = (mouth_open_ratio / 100.0) * 0.015

    mesh: list[list[float]] = []
    for x, y in _neutral_mesh_template():
        dx = x - 0.5
        dy = y - 0.52
        if y > 0.56:
            dy += mouth_shift
        mesh.append([round(cx + dx, 4), round(cy + dy, 4)])

    return {
        'mesh': mesh,
        'pose': [
            [round(cx, 4), round(cy, 4)],
            [round(cx - 0.12, 4), round(cy + 0.18, 4)],
            [round(cx + 0.12, 4), round(cy + 0.18, 4)],
        ],
    }
