import json, urllib.request, traceback, sys

data = {
    "blink_rate": 20,
    "eye_closure_ratio": 5.0,
    "head_angle": 0.0,
    "shoulder_balance": 0.0,
    "session_minutes": 5,
    "break_minutes": 0,
    "activity_bursts": 2
}

req = urllib.request.Request(
    "http://127.0.0.1:8000/analyze/mock",
    data=json.dumps(data).encode('utf-8'),
    headers={"Content-Type": "application/json"},
)

try:
    with urllib.request.urlopen(req, timeout=10) as r:
        print('RESPONSE CODE:', r.status)
        body = r.read().decode()
        print(body)
except Exception as e:
    print('REQUEST EXCEPTION:', e, file=sys.stderr)
    traceback.print_exc()
    sys.exit(1)
