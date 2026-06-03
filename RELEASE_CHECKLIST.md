# HumanGuardian AI Release Checklist

## Build

- [ ] `npm ci`
- [ ] `npm run build:python-win`
- [ ] `npm run tauri:build`
- [ ] `npm run copy:python-runtime`

## Verify Artifacts

- [ ] `powershell -ExecutionPolicy Bypass -File ./scripts/verify_release.ps1`
- [ ] Confirm installer files exist under `src-tauri/target/release/bundle`
- [ ] Confirm `python-venv` is present in release output paths

## Smoke Test (Packaged)

- [ ] Install/run packaged app
- [ ] Confirm backend `/health` responds
- [ ] Confirm "Analyze sample" works
- [ ] Confirm Start Live works with consent on

## Final QA

- [ ] Startup with camera unavailable shows graceful status
- [ ] Startup with backend delayed eventually recovers (health retry)
- [ ] No console errors in normal usage
