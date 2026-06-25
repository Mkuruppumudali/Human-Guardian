# HumanGuardian AI

Privacy-first desktop wellness assistant for long screen-time sessions.

## Feature status (~90% of full vision)

| Feature | Status |
|---------|--------|
| Onboarding (name, age, schedule, health focus, privacy) | Done |
| Webcam AI (blink, yawn, posture, fatigue scores) | Done |
| Personal baseline (7-day Digital Wellness Twin) | Done |
| Screen time, idle, keyboard/mouse bursts | Done (while app runs) |
| Work vs entertainment (window title classifier) | Done (Tauri desktop on Windows) |
| Smart water / break reminders | Done |
| Desktop notifications | Done (Tauri + browser fallback) |
| Burnout risk (3-week trends) | Done |
| Weekly / monthly reports + export / print PDF | Done |
| Health timeline charts | Done |
| Auto-start on login | Done (Tauri setting) |
| Pause monitoring + delete local data | Done |
| Production Windows installer | Scripts exist — run `npm run tauri:build:win` |
| Movement deficiency monitor (sit/stand, movement score) | Done |
| Vision protection (distance, lighting, eye health score) | Done |
| ONNX faster inference | Not implemented (optional) |
| macOS / Linux foreground window titles | Not implemented (Windows only) |
| System-wide tracking when app is closed | Done (Windows desktop background tracking while hidden) |

**Not medical software** — patterns only; no disease diagnosis.

## Run (development)

```powershell
cd health-app
npm install
python -m pip install -r python-ai\requirements.txt
npm run dev
```

- **`npm run dev`** — Python API + Vite + Tauri desktop window
- **`npm run dev:web`** — Python API + browser at http://127.0.0.1:5173

### Webcam on Windows

The camera is used by **Python**, not the browser. Allow **Settings → Privacy → Camera → desktop apps / Python**. In-app **Start Live** does not show a browser permission popup.

Face and posture analysis uses **MediaPipe Tasks** (Face Landmarker + Pose Landmarker). On first **Start Live**, ~10 MB of models download into `python-ai/models/` (or run `python -c "from app.mediapipe_runtime import ensure_models; ensure_models()"` from `python-ai`). Requires **MediaPipe 0.10+** on **Python 3.10–3.13**.

## App sections

- **Dashboard** — live monitoring, scores, reminders
- **Screen time** — work / entertainment / top apps
- **Timeline** — wellness history charts
- **Reports** — weekly & monthly markdown, download, print to PDF
- **Wellness Twin** — baseline learning + burnout risk

## Project layout

- `src/` — React UI
- `src-tauri/` — Tauri (notifications, autostart, active window on Windows)
- `python-ai/` — FastAPI, MediaPipe, SQLite
