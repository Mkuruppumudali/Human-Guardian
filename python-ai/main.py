from __future__ import annotations

import asyncio
import logging
import os
import queue
import time
from dataclasses import asdict
from typing import Literal

logger = logging.getLogger(__name__)

import uvicorn
from fastapi import APIRouter, FastAPI, WebSocket, WebSocketDisconnect, Request, Depends, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

API_TOKEN = os.environ.get("HUMANGUARDIAN_API_TOKEN", "")


async def verify_token_http(request: Request) -> None:
    if not API_TOKEN:
        return
    auth = request.headers.get("Authorization", "")
    if not auth.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Unauthorized")
    token = auth[7:].strip()
    if token != API_TOKEN:
        raise HTTPException(status_code=401, detail="Unauthorized")

from app.activity_store import (
    activity_for_scoring,
    app_switches_per_hour,
    get_focus_metrics,
    get_meeting_metrics,
    get_today_activity,
    compute_wrist_score,
    log_reminder_event,
    record_water_reminder,
    sync_activity,
)
from app.app_classifier import classify_window_title
from app.baseline import get_user_baseline
from app.burnout import compute_burnout_assessment
from app.camera_probe import probe_camera
from app.classifier_rules import add_rule, delete_rule, list_rules
from app.capture import CaptureWorker
from app.energy_log import log_energy, get_today_energy, clear_energy_logs
from app.habit_streaks import auto_mark_posture, clear_habit_streaks, compute_streaks, mark_habit
from app.profile import get_profile, save_profile
from app.mediapipe_runtime import get_models_download_state, start_models_download
from app.movement_monitor import enrich_movement_metrics
from app.reminders import generate_reminders, record_stretch_done
from app.reports import build_focus_hours_report, build_monthly_report, build_timeline, build_weekly_report, build_wellness_twin
from app.scoring import WellnessSnapshot, compute_cognitive_load, score_from_capture_metrics, score_session
from app.sleep_log import clear_sleep_logs, get_sleep_history, get_today_sleep, log_sleep
from app.ergonomic_assessment import assess_ergonomics
from app.vision_protection import VisionProtection, request_vision_recalibration
from app.wellness_logs import (
    get_light_trend,
    get_today_wellness_summary,
    log_movement_snapshot,
    log_vision_snapshot,
    update_hourly_brightness,
)
from app.storage import (
    clear_all_data,
    ensure_database,
    fetch_recent,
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


class ActivitySyncInput(BaseModel):
    date: str | None = None
    screen_seconds: int = Field(ge=0)
    active_seconds: int = Field(ge=0)
    idle_seconds: int = Field(ge=0)
    interaction_count: int = Field(ge=0)
    system_idle_sec: int = Field(default=0, ge=0, le=24 * 60 * 60)
    active_window: str = ''
    tick_seconds: int = Field(default=1, ge=1, le=30)


class SettingsUpdate(BaseModel):
    monitoring_paused: bool | None = None
    autostart_enabled: bool | None = None


class ClassifierRuleInput(BaseModel):
    pattern: str = Field(min_length=1, max_length=200)
    category: Literal['work', 'entertainment', 'break', 'neutral']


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
    blue_light_after: str = '20:00'


class SleepLogInput(BaseModel):
    hours_slept: float = Field(ge=0.0, le=24.0)
    quality: int = Field(ge=1, le=5)
    date: str | None = None


class EnergyLogInput(BaseModel):
    period: Literal['morning', 'afternoon', 'evening']
    level: int = Field(ge=1, le=3)
    date: str | None = None


class PomodoroCompleteInput(BaseModel):
    work_minutes: int = Field(default=25, ge=1, le=120)
    break_minutes: int = Field(default=5, ge=1, le=60)


app = FastAPI(title='HumanGuardian AI', version='0.3.0')
protected = APIRouter(dependencies=[Depends(verify_token_http)])
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        'http://localhost:1420',
        'http://127.0.0.1:1420',
        'http://localhost:5173',
        'http://127.0.0.1:5173',
        'http://localhost:5174',
        'http://127.0.0.1:5174',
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


@protected.get('/camera/status')
def camera_status() -> dict[str, object]:
    return probe_camera()


@protected.get('/models/status')
def models_status() -> dict[str, object]:
    return get_models_download_state()


@protected.post('/models/ensure')
def models_ensure() -> dict[str, object]:
    return start_models_download()


@protected.get('/profile')
def read_profile() -> dict[str, object]:
    return get_profile()


@protected.post('/profile')
def write_profile(payload: UserProfileInput) -> dict[str, object]:
    return save_profile(payload.model_dump())


@protected.get('/settings')
def read_settings() -> dict[str, object]:
    return {
        'monitoring_paused': is_monitoring_paused(),
        'autostart_enabled': get_setting('autostart_enabled', '0') == '1',
    }


@protected.post('/settings')
def update_settings(payload: SettingsUpdate) -> dict[str, object]:
    if payload.monitoring_paused is not None:
        set_setting('monitoring_paused', '1' if payload.monitoring_paused else '0')
    if payload.autostart_enabled is not None:
        set_setting('autostart_enabled', '1' if payload.autostart_enabled else '0')
    return read_settings()


@protected.delete('/data')
def delete_data() -> dict[str, int]:
    removed = clear_all_data()
    return {'removed': removed}


@protected.delete('/account')
def delete_account() -> dict[str, object]:
    """Wipe all data and reset the profile so onboarding runs again on next launch."""
    from app.profile import save_profile
    removed = clear_all_data()
    save_profile({'onboarding_completed': False, 'name': '', 'webcam_consent': False})
    return {'status': 'ok', 'removed': removed}


@protected.get('/baseline')
def baseline() -> dict[str, object]:
    return get_user_baseline()


@protected.get('/wellness-twin')
def wellness_twin() -> dict[str, object]:
    return build_wellness_twin()


@protected.get('/burnout')
def burnout() -> dict[str, object]:
    return compute_burnout_assessment()


@protected.get('/wellness/today')
def wellness_today() -> dict[str, object]:
    return get_today_wellness_summary()


@protected.get('/notifications/check')
def notifications_check() -> dict[str, object]:
    """Return health reminders based on stored activity + last wellness snapshot.
    Does not require a live WebSocket or camera — safe to poll from background processes."""
    from datetime import datetime, timedelta
    import sqlite3 as _sqlite3
    from .storage import DB_PATH, ensure_database as _ensure_db

    _ensure_db()
    connection = _sqlite3.connect(DB_PATH)
    connection.row_factory = _sqlite3.Row
    try:
        cutoff = (datetime.utcnow() - timedelta(hours=2)).isoformat()
        row = connection.execute(
            'SELECT fatigue_score, posture_score, eye_strain_score, stress_score, wellness_score '
            'FROM session_metrics WHERE timestamp >= ? ORDER BY id DESC LIMIT 1',
            (cutoff,),
        ).fetchone()
    finally:
        connection.close()

    baseline_data = get_user_baseline()
    act = get_today_activity()
    profile = get_profile()

    if row:
        fatigue = int(row['fatigue_score'])
        posture = int(row['posture_score'])
        eye_strain = int(row['eye_strain_score'])
        stress = int(row['stress_score'])
        wellness = int(row['wellness_score'])
    else:
        fatigue, posture, eye_strain, stress, wellness = 40, 40, 40, 40, 60

    session_min = act.get('screen_seconds', 0) // 60
    break_min = act.get('break_seconds', 0) // 60

    reminder_objs = generate_reminders(
        fatigue_score=fatigue,
        posture_score=posture,
        eye_strain_score=eye_strain,
        stress_score=stress,
        wellness_score=wellness,
        blink_rate=15,
        session_minutes=session_min,
        break_minutes=break_min,
        yawn_count=0,
        baseline=baseline_data,
        activity=act,
        profile=profile,
        movement={},
        vision={},
    )
    return {'reminders': reminder_objs, 'session_minutes': session_min}


@protected.post('/vision/calibrate')
def vision_calibrate() -> dict[str, str]:
    request_vision_recalibration()
    return {
        'status': 'ok',
        'message': 'Sit at your comfortable screen distance. Calibration completes in ~30 seconds of live monitoring.',
    }


@protected.post('/ergonomic/calibrate')
def ergonomic_calibrate() -> dict[str, str]:
    set_setting('ergonomic_recalibrate', '1')
    return {
        'status': 'ok',
        'message': 'Sit in your natural posture. Ergonomic baseline will be re-learned over the next 3 seconds.',
    }


@protected.get('/classifier/rules')
def classifier_rules_list() -> dict[str, object]:
    return {'items': list_rules()}


@protected.post('/classifier/rules')
def classifier_rules_add(payload: ClassifierRuleInput) -> dict[str, object]:
    try:
        rule = add_rule(payload.pattern, payload.category)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return rule


@protected.delete('/classifier/rules/{rule_id}')
def classifier_rules_delete(rule_id: int) -> dict[str, object]:
    if not delete_rule(rule_id):
        raise HTTPException(status_code=404, detail='Rule not found')
    return {'status': 'ok', 'id': rule_id}


@protected.get('/classifier/preview')
def classifier_preview(title: str = '') -> dict[str, str]:
    return {'title': title, 'category': classify_window_title(title)}


@protected.get('/reports/weekly')
def weekly_report() -> dict[str, object]:
    return build_weekly_report()


@protected.get('/reports/monthly')
def monthly_report() -> dict[str, object]:
    return build_monthly_report()


@protected.get('/timeline')
def timeline(days: int = 14) -> dict[str, object]:
    return build_timeline(days=min(max(days, 1), 90))


@protected.get('/activity/today')
def activity_today() -> dict[str, object]:
    return get_today_activity()


@protected.post('/activity/sync')
def activity_sync(payload: ActivitySyncInput) -> dict[str, object]:
    return sync_activity(payload.model_dump())


@protected.post('/activity/water-complete')
def water_complete() -> dict[str, str]:
    record_water_reminder(sent=False, completed=True)
    return {'status': 'ok'}


@protected.post('/wellness/sleep-log')
def post_sleep_log(payload: SleepLogInput) -> dict[str, object]:
    from datetime import datetime as _dt
    date = payload.date or _dt.utcnow().strftime('%Y-%m-%d')
    return log_sleep(date, payload.hours_slept, payload.quality)


@protected.get('/wellness/sleep-log/today')
def get_sleep_log_today() -> dict[str, object]:
    result = get_today_sleep()
    return result if result is not None else {}


@protected.get('/wellness/sleep-log/history')
def get_sleep_log_history(days: int = 14) -> dict[str, object]:
    return {'items': get_sleep_history(days=min(days, 90))}


@protected.post('/wellness/energy-log')
def post_energy_log(payload: EnergyLogInput) -> dict[str, object]:
    from datetime import datetime as _dt
    date = payload.date or _dt.utcnow().strftime('%Y-%m-%d')
    return log_energy(date, payload.period, payload.level)


@protected.get('/wellness/energy-today')
def get_energy_today() -> dict[str, object]:
    return {'entries': get_today_energy()}


@protected.get('/wellness/streaks')
def habit_streaks() -> dict[str, object]:
    return compute_streaks()


@protected.post('/activity/break-complete')
def break_complete() -> dict[str, str]:
    from datetime import datetime as _dt
    mark_habit(_dt.utcnow().strftime('%Y-%m-%d'), 'break', met=True)
    return {'status': 'ok'}


@protected.post('/activity/stretch-done')
def stretch_done() -> dict[str, str]:
    record_stretch_done()
    return {'status': 'ok'}


@protected.post('/activity/pomodoro-complete')
def pomodoro_complete(payload: PomodoroCompleteInput) -> dict[str, object]:
    from datetime import datetime as _dt
    ts = _dt.utcnow().isoformat(timespec='seconds') + 'Z'
    log_reminder_event('pomodoro', f'Completed {payload.work_minutes}min pomodoro + {payload.break_minutes}min break')
    return {'status': 'ok', 'timestamp': ts}


@protected.get('/wellness/light-trend')
def light_trend(hours: int = 8) -> dict[str, object]:
    return {'data': get_light_trend(hours=min(hours, 24))}


@protected.get('/reports/focus-hours')
def focus_hours_report() -> dict[str, object]:
    return build_focus_hours_report()


@protected.post('/analyze/mock')
def analyze_mock(payload: SessionInput) -> dict[str, object]:
    baseline_data = get_user_baseline()
    act = activity_for_scoring()
    merged = {**payload.model_dump(), **act}
    snapshot = score_session(**merged, baseline=baseline_data)
    save_snapshot(snapshot)
    return asdict(snapshot)


@protected.get('/history')
def history(limit: int = 14) -> dict[str, object]:
    return {'items': fetch_recent(limit=limit)}


app.include_router(protected)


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
    if API_TOKEN:
        token = websocket.query_params.get("token")
        if token != API_TOKEN:
            await websocket.accept()
            await websocket.send_json(
                {
                    'paused': True,
                    'notes': 'Unauthorized: Invalid API Token.',
                }
            )
            await websocket.close(code=3000)
            return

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
        sample_interval = float(sample_param) if sample_param is not None else 0.033
    except (TypeError, ValueError):
        sample_interval = 0.033

    worker = CaptureWorker(
        capture_q,
        sample_interval=sample_interval,
        stream_frames=want_frames,
        simulate=simulate,
    )
    worker.start()

    session_start = time.time()
    last_save_at = 0.0
    baseline_data = get_user_baseline()
    profile = get_profile()

    try:
        while True:
            try:
                metrics = await asyncio.to_thread(capture_q.get, True, 1.0)
            except queue.Empty:
                continue

            try:
                act = activity_for_scoring()
                session_minutes = max(
                    int((time.time() - session_start) // 60),
                    act['session_minutes'],
                )
                break_minutes = act['break_minutes']

                movement = enrich_movement_metrics(
                    dict(metrics.get('movement') or {}),
                    break_minutes,
                )
                vision = VisionProtection.enrich_payload(
                    dict(metrics.get('vision') or {}),
                    blink_rate=int(metrics.get('blink_rate', 0)),
                    break_minutes=break_minutes,
                )
                metrics = {**metrics, 'movement': movement, 'vision': vision}

                enriched = score_from_capture_metrics(
                    metrics,
                    session_minutes=session_minutes,
                    break_minutes=break_minutes,
                    activity_bursts=act['activity_bursts'],
                    baseline=baseline_data,
                )
                movement = enrich_movement_metrics(
                    movement,
                    break_minutes,
                    posture_score=int(enriched['posture_score']),
                )
                vision['recommended_color_warmth'] = VisionProtection.recommend_color_warmth(
                    float(vision.get('brightness_smoothed', vision.get('brightness', 128))),
                    time.localtime().tm_hour,
                    int(enriched.get('fatigue_score', 50)),
                )
                enriched['movement'] = movement
                enriched['vision'] = vision
                enriched['movement_score'] = movement.get('movement_score', 0)
                enriched['eye_health_score'] = vision.get('eye_health_score', 0)
                today_activity = get_today_activity()

                # --- New metrics wiring ---
                hints = {'system_idle_sec': int(today_activity.get('idle_seconds', 0) > 0)}
                last_win = str(today_activity.get('last_active_window', ''))
                last_cat = classify_window_title(last_win)

                focus_data = get_focus_metrics(
                    system_idle_sec=int(metrics.get('system_idle_sec', 0)),
                    active_window=last_win,
                    category=last_cat,
                )
                focus_streak_min = float(focus_data.get('focus_streak_min', 0.0))

                meeting_data = get_meeting_metrics(last_cat, tick_seconds=1)
                meeting_minutes = float(meeting_data.get('meeting_minutes', 0.0))

                wrist_score = compute_wrist_score()

                neck_forward = float(metrics.get('neck_forward', 0.0))
                head_pitch = float(metrics.get('head_pitch', 0.0))

                ergonomic = assess_ergonomics(
                    head_angle=float(metrics.get('head_angle', 0.0)),
                    neck_forward=neck_forward,
                    shoulder_balance=float(metrics.get('shoulder_balance', 0.0)),
                    head_pitch=head_pitch,
                )
                ergonomic['calibrated'] = bool(metrics.get('ergonomic_calibrated', False))

                switches_per_h = app_switches_per_hour()
                screen_s = today_activity.get('screen_seconds', 0)
                idle_s = today_activity.get('idle_seconds', 0)
                idle_fraction = idle_s / max(screen_s, 1)
                cognitive_load = compute_cognitive_load(switches_per_h, idle_fraction, focus_streak_min)

                reminder_objs = generate_reminders(
                    fatigue_score=enriched['fatigue_score'],
                    posture_score=enriched['posture_score'],
                    eye_strain_score=enriched['eye_strain_score'],
                    stress_score=enriched['stress_score'],
                    wellness_score=enriched['wellness_score'],
                    blink_rate=int(enriched.get('blink_rate', 0)),
                    session_minutes=session_minutes,
                    break_minutes=act['break_minutes'],
                    yawn_count=int(enriched.get('yawn_count', 0)),
                    baseline=baseline_data,
                    activity=today_activity,
                    profile=profile,
                    movement=movement,
                    vision=vision,
                    neck_forward=neck_forward,
                    wrist_score=wrist_score,
                    focus_streak_min=focus_streak_min,
                    meeting_minutes=meeting_minutes,
                )
                enriched['reminders'] = [r['message'] for r in reminder_objs]
                enriched['reminder_details'] = reminder_objs
                enriched['session_minutes'] = session_minutes
                enriched['break_minutes'] = act['break_minutes']
                enriched['activity'] = today_activity
                enriched['focus_streak_min'] = focus_streak_min
                enriched['focus_state'] = focus_data.get('focus_state', 'idle')
                enriched['meeting_minutes'] = meeting_minutes
                enriched['in_meeting'] = meeting_data.get('in_meeting', False)
                enriched['wrist_score'] = wrist_score
                enriched['neck_forward'] = neck_forward
                enriched['cognitive_load'] = cognitive_load
                enriched['ergonomic'] = ergonomic

                for r in reminder_objs[:1]:
                    log_reminder_event(r['kind'], r['message'])

                now = time.time()
                if now - last_save_at >= SAVE_INTERVAL_SECONDS:
                    save_snapshot(_snapshot_from_enriched(enriched))
                    log_movement_snapshot(movement)
                    log_vision_snapshot(vision, blink_rate=int(enriched.get('blink_rate', 0)))
                    update_hourly_brightness(float(vision.get('brightness', 0)))
                    auto_mark_posture(int(enriched.get('posture_score', 50)))
                    last_save_at = now
                    baseline_data = get_user_baseline()

                await websocket.send_json(enriched)
            except WebSocketDisconnect:
                raise
            except Exception as exc:
                logger.exception('WebSocket metrics loop error: %s', exc)
                try:
                    await websocket.send_json({'error': 'Processing error — monitoring continues'})
                except Exception:
                    raise WebSocketDisconnect(code=1011)
    except WebSocketDisconnect:
        pass
    finally:
        worker.stop()


if __name__ == '__main__':
    uvicorn.run('main:app', host='127.0.0.1', port=8000, reload=True)
