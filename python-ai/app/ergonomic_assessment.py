from __future__ import annotations
from typing import Any

# Thresholds — calibration-relative deviations from personal neutral baseline
# neck_forward and head_pitch are 0 at calibrated posture and grow with deviation
_HEAD_ROTATION_WARN = 8.0    # degrees (inter-ear normalised * 50)
_HEAD_ROTATION_HIGH = 15.0
_NECK_FORWARD_WARN = 2.0     # deviation units above calibrated baseline
_NECK_FORWARD_HIGH = 5.0
_SHOULDER_WARN = 3.0         # normalised * 100
_SHOULDER_HIGH = 6.0
_PITCH_LOW_WARN = 4.0        # deviation above baseline (looking down / monitor too low)
_PITCH_LOW_HIGH = 9.0
_PITCH_HIGH_WARN = -4.0      # deviation below baseline (looking up / monitor too high)


def assess_ergonomics(
    *,
    head_angle: float,
    neck_forward: float,
    shoulder_balance: float,
    head_pitch: float,
) -> dict[str, Any]:
    """Return ergonomic assessment dict from current posture measurements.

    All input values come from webcam landmark analysis (no extra hardware needed).
    head_angle:       left(+)/right(-) head rotation in degrees
    neck_forward:     forward head lean index (higher = more forward)
    shoulder_balance: left shoulder lower(+) / right shoulder lower(-), scaled
    head_pitch:       positive = looking down (monitor too low), negative = looking up
    """
    issues: list[dict[str, str]] = []
    deductions = 0

    # ── Head rotation (left / right) ────────────────────────────────────────
    abs_angle = abs(head_angle)
    if abs_angle >= _HEAD_ROTATION_HIGH:
        side = 'left' if head_angle > 0 else 'right'
        issues.append({
            'type': 'head_rotation',
            'severity': 'high',
            'message': f'Head significantly rotated {side}. Position your screen directly in front of you.',
        })
        deductions += 25
    elif abs_angle >= _HEAD_ROTATION_WARN:
        side = 'left' if head_angle > 0 else 'right'
        issues.append({
            'type': 'head_rotation',
            'severity': 'medium',
            'message': f'Head slightly turned {side}. Centre your screen with your body.',
        })
        deductions += 12

    # ── Forward head posture (neck lean) ────────────────────────────────────
    if neck_forward >= _NECK_FORWARD_HIGH:
        issues.append({
            'type': 'neck_forward',
            'severity': 'high',
            'message': 'Significant forward head posture. Pull your head back and tuck your chin slightly.',
        })
        deductions += 28
    elif neck_forward >= _NECK_FORWARD_WARN:
        issues.append({
            'type': 'neck_forward',
            'severity': 'medium',
            'message': 'Mild forward head posture. Align your ears directly over your shoulders.',
        })
        deductions += 14

    # ── Shoulder alignment ───────────────────────────────────────────────────
    abs_balance = abs(shoulder_balance)
    if abs_balance >= _SHOULDER_HIGH:
        high_side = 'Right' if shoulder_balance < 0 else 'Left'
        issues.append({
            'type': 'shoulder_alignment',
            'severity': 'medium',
            'message': f'{high_side} shoulder is elevated. Relax both shoulders evenly and check armrest heights.',
        })
        deductions += 18
    elif abs_balance >= _SHOULDER_WARN:
        issues.append({
            'type': 'shoulder_alignment',
            'severity': 'low',
            'message': 'Slight shoulder imbalance. Let both shoulders drop to the same level.',
        })
        deductions += 8

    # ── Monitor height (inferred from head pitch) ────────────────────────────
    if head_pitch >= _PITCH_LOW_HIGH:
        issues.append({
            'type': 'monitor_height',
            'severity': 'high',
            'message': 'Your monitor appears too low, which may contribute to neck strain. Raise it so the top edge is at or slightly below eye level.',
        })
        deductions += 22
    elif head_pitch >= _PITCH_LOW_WARN:
        issues.append({
            'type': 'monitor_height',
            'severity': 'medium',
            'message': 'Monitor may be slightly low. Try raising it a few centimetres.',
        })
        deductions += 12
    elif head_pitch <= _PITCH_HIGH_WARN:
        issues.append({
            'type': 'monitor_height',
            'severity': 'low',
            'message': 'Monitor may be too high. The top of the screen should align with eye level.',
        })
        deductions += 8

    monitor_status = (
        'low' if head_pitch >= _PITCH_LOW_WARN
        else 'high' if head_pitch <= _PITCH_HIGH_WARN
        else 'ok'
    )

    return {
        'ergonomic_score': max(0, 100 - deductions),
        'issues': issues,
        'primary_issue': issues[0] if issues else None,
        'head_rotation_deg': round(head_angle, 1),
        'neck_forward_idx': round(neck_forward, 1),
        'shoulder_balance': round(shoulder_balance, 1),
        'head_pitch_deg': round(head_pitch, 1),
        'monitor_height_status': monitor_status,
    }
