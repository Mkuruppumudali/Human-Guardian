from __future__ import annotations

import asyncio
import queue
import time
from datetime import datetime

import uvicorn
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from dataclasses import asdict
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from app.baseline import get_user_baseline
from app.capture import CaptureWorker
from app.profile import get_profile, save_profile
from app.reminders import generate_reminders
from app.scoring import WellnessSnapshot, score_from_capture_metrics, score_session
from app.storage import (
    clear_all_data,
    ensure_database,
    fetch_recent,
    fetch_weekly_summary,
    fetch_monthly_summary,
    get_setting,
    is_monitoring_paused,
    save_snapshot,
    set_setting,
)

capture_q: queue.Queue = queue.Queue(maxsize=8)
SAVE_INTERVAL_SECONDS = 60.0


class SessionInput(BaseModel):
    blink_rate: int = Field(ge=0, le=100)
    eye_closure_ratio: float = Field(ge=0.0, le=100.0)
    head_angle: float = Field(ge=-100.0, le=100.0)
    shoulder_balance: float = Field(ge=-100.0, le=100.0)
    session_minutes: int = Field(ge=0, le=24 * 60)
    break_minutes: int = Field(ge=0, le=24 * 60)
    activity_bursts: int = Field(ge=0, le=200)
    yawn_count: int = Field(default=0, ge=0, le=50)
    mouth_open_ratio: float = Field(default=0.0, ge=0.0, le=100.0)


class SettingsUpdate(BaseModel):
    monitoring_paused: bool | None = None


class UserProfileInput(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    age: int | None = Field(default=None, ge=13, le=120)
    gender: str = 'prefer_not_to_say'
    occupation: str = 'office_worker'
    work_type: str = 'full_time'
    wake_time: str = '07:00'
    work_start: str = '09:00'
    work_end: str = '17:00'
    typical_screen_hours: float = Field(ge=1, le=16)
    water_reminder: str = 'normal'
    break_reminder: str = 'normal'
    health_focus: list[str] = Field(default_factory=list)
    webcam_consent: bool = False
    notifications_enabled: bool = True
    onboarding_completed: bool = False


app = FastAPI(title='HumanGuardian AI', version='0.2.0')
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        'http://localhost:1420',
        'http://127.0.0.1:1420',
        'http://localhost:5173',
        'http://127.0.0.1:5173',
        'tauri://localhost',
    ],
    allow_credentials=True,
    allow_methods=['*'],
    allow_headers=['*'],
)


@app.on_event('startup')
def startup() -> None:
    ensure_database()


@app.get('/health')
def health() -> dict[str, str]:
    return {'status': 'ok', 'service': 'HumanGuardian AI'}


@app.get('/profile')
def read_profile() -> dict[str, object]:
    return get_profile()


@app.post('/profile')
def write_profile(payload: UserProfileInput) -> dict[str, object]:
    return save_profile(payload.model_dump())


@app.get('/settings')
def read_settings() -> dict[str, object]:
    return {
        'monitoring_paused': is_monitoring_paused(),
    }


@app.post('/settings')
def update_settings(payload: SettingsUpdate) -> dict[str, object]:
    if payload.monitoring_paused is not None:
        set_setting('monitoring_paused', '1' if payload.monitoring_paused else '0')
    return read_settings()


@app.delete('/data')
def delete_data() -> dict[str, int]:
    removed = clear_all_data()
    return {'removed': removed}


@app.get('/baseline')
def baseline() -> dict[str, object]:
    return get_user_baseline()


@app.get('/reports/weekly')
def weekly_report() -> dict[str, object]:
    return fetch_weekly_summary()


@app.get('/reports/monthly')
def monthly_report() -> dict[str, object]:
    return fetch_monthly_summary()


@app.post('/analyze/mock')
def analyze_mock(payload: SessionInput) -> dict[str, object]:
    baseline_data = get_user_baseline()
    snapshot = score_session(**payload.model_dump(), baseline=baseline_data)
    save_snapshot(snapshot)
    return asdict(snapshot)


@app.get('/history')
def history(limit: int = 14) -> dict[str, object]:
    return {'items': fetch_recent(limit=limit)}


def _snapshot_from_enriched(data: dict) -> WellnessSnapshot:
    return WellnessSnapshot(
        timestamp=data['timestamp'],
        fatigue_score=int(data['fatigue_score']),
        posture_score=int(data['posture_score']),
        eye_strain_score=int(data['eye_strain_score']),
        stress_score=int(data['stress_score']),
        wellness_score=int(data['wellness_score']),
        notes=str(data.get('notes', '')),
    )


@app.websocket('/analyze/live')
async def analyze_live(websocket: WebSocket):
    await websocket.accept()

    if is_monitoring_paused():
        await websocket.send_json(
            {
                'paused': True,
                'notes': 'Monitoring is paused in settings. Resume to analyze webcam.',
            }
        )
        await websocket.close()
        return

    frames_param = websocket.query_params.get('frames')
    want_frames = frames_param == '1'
    simulate_param = websocket.query_params.get('simulate')
    simulate = simulate_param == '1'
    sample_param = websocket.query_params.get('sample_interval')
    try:
        sample_interval = float(sample_param) if sample_param is not None else 0.8
    except (TypeError, ValueError):
        sample_interval = 0.8

    worker = CaptureWorker(
        capture_q,
        sample_interval=sample_interval,
        stream_frames=want_frames,
        simulate=simulate,
    )
    worker.start()

    session_start = time.time()
    last_save_at = 0.0
    break_minutes = 0
    baseline_data = get_user_baseline()

    try:
        while True:
            try:
                metrics = await asyncio.to_thread(capture_q.get, True, 1.0)
            except queue.Empty:
                continue

            session_minutes = int((time.time() - session_start) // 60)
            enriched = score_from_capture_metrics(
                metrics,
                session_minutes=session_minutes,
                break_minutes=break_minutes,
                baseline=baseline_data,
            )
            reminders = generate_reminders(
                fatigue_score=enriched['fatigue_score'],
                posture_score=enriched['posture_score'],
                eye_strain_score=enriched['eye_strain_score'],
                stress_score=enriched['stress_score'],
                wellness_score=enriched['wellness_score'],
                blink_rate=int(enriched.get('blink_rate', 0)),
                session_minutes=session_minutes,
                break_minutes=break_minutes,
                yawn_count=int(enriched.get('yawn_count', 0)),
                baseline=baseline_data,
            )
            enriched['reminders'] = reminders
            enriched['session_minutes'] = session_minutes
            enriched['break_minutes'] = break_minutes

            now = time.time()
            if now - last_save_at >= SAVE_INTERVAL_SECONDS:
                save_snapshot(_snapshot_from_enriched(enriched))
                last_save_at = now
                baseline_data = get_user_baseline()

            await websocket.send_json(enriched)
    except WebSocketDisconnect:
        pass
    finally:
        worker.stop()


if __name__ == '__main__':
    uvicorn.run('main:app', host='127.0.0.1', port=8000, reload=True)
