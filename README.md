# HumanGuardian AI

HumanGuardian AI is a privacy-first desktop wellness assistant for people who spend long hours in front of screens.

## Current scaffold

- Tauri + React + TypeScript desktop shell
- Python AI service skeleton
- SQLite local storage layer
- Wellness dashboard starter UI

## What is in place now

- Desktop app manifest and frontend shell
- Live webcam analysis (MediaPipe + OpenCV) with blink, yawn, posture signals
- Wellness scoring, reminder engine, and 7-day baseline averages
- Auto-save snapshots every 60s during live monitoring
- Dashboard wired to SQLite history, live WebSocket, and weekly summary
- First-launch onboarding: name, age, gender, work schedule, health focus, reminders, privacy
- Profile stored in SQLite; editable from Settings → Edit profile
- Settings: pause monitoring, simulated capture, delete local history

## Next build steps

1. OS-level screen time and keyboard/mouse activity tracking
2. Tauri desktop notifications for reminders
3. 7-day baseline UI and richer weekly/monthly PDF-style reports
4. Packaged installer smoke test on a machine without Python preinstalled
5. ONNX export for faster on-device inference (optional)

## Run (development)

```powershell
cd health-app
npm install
python -m pip install -r python-ai\requirements.txt
npm run dev
```

- **`npm run dev`** — Python API + Tauri desktop window
- **`npm run dev:web`** — Python API + browser at http://127.0.0.1:5173 (if Tauri fails on Windows)

## Planned folders

- `src/` for the React UI
- `src-tauri/` for the Tauri backend
- `python-ai/` for webcam AI and local analytics
