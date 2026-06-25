# MediaPipe task models

Face and pose `.task` files are downloaded automatically on first **Start Live** (~10 MB total) into this folder.

To pre-download without the app:

```powershell
cd python-ai
python -c "from app.mediapipe_runtime import ensure_models; ensure_models(); print('ok')"
```
