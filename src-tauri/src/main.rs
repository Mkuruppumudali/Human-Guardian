#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::path::PathBuf;
use std::process::Command;
use std::sync::{Mutex, OnceLock};
use std::thread;
use std::time::Duration;

use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Emitter, Manager,
};

static API_TOKEN: OnceLock<String> = OnceLock::new();
static PYTHON_CHILD: OnceLock<Mutex<Option<std::process::Child>>> = OnceLock::new();
static BACKGROUND_MONITORING_ACTIVE: OnceLock<Mutex<bool>> = OnceLock::new();
static APP_HANDLE: OnceLock<tauri::AppHandle> = OnceLock::new();

fn get_token() -> &'static str {
    API_TOKEN.get_or_init(|| {
        // Use OS-seeded RandomState (re-keyed per instance) as entropy source.
        // Each RandomState::new() draws a fresh 128-bit key from the OS RNG,
        // giving us 4 × 64 bits = 256 bits of cryptographically seeded output.
        use std::collections::hash_map::RandomState;
        use std::hash::{BuildHasher, Hasher};
        let mut token = String::with_capacity(64);
        for i in 0u64..4 {
            let state = RandomState::new();
            let mut h = state.build_hasher();
            h.write_u64(i);
            token.push_str(&format!("{:016x}", h.finish()));
        }
        token
    })
}

#[tauri::command]
fn get_api_token() -> String {
    get_token().to_string()
}

#[cfg(windows)]
use windows::Win32::System::SystemInformation::GetTickCount;
#[cfg(windows)]
use windows::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};

#[cfg(windows)]
fn active_window_title() -> String {
    use std::os::windows::ffi::OsStringExt;
    use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowTextLengthW, GetWindowTextW};

    unsafe {
        let hwnd = GetForegroundWindow();
        if hwnd.0.is_null() {
            return String::new();
        }
        let len = GetWindowTextLengthW(hwnd);
        let mut buffer = vec![0u16; len as usize + 1];
        let copied = GetWindowTextW(hwnd, &mut buffer);
        if copied == 0 {
            return String::new();
        }
        let os_string = std::ffi::OsString::from_wide(&buffer[..copied as usize]);
        os_string.to_string_lossy().into_owned()
    }
}

#[cfg(not(windows))]
fn active_window_title() -> String {
    String::new()
}

#[tauri::command]
fn get_active_window_title() -> String {
    active_window_title()
}

#[tauri::command]
fn start_background_monitoring(app: tauri::AppHandle) {
    if let Some(mutex) = BACKGROUND_MONITORING_ACTIVE.get() {
        if let Ok(guard) = mutex.lock() {
            if *guard {
                return; // Already running
            }
        }
    }

    let _ = BACKGROUND_MONITORING_ACTIVE.set(Mutex::new(true));

    thread::spawn(move || {
        loop {
            if let Some(mutex) = BACKGROUND_MONITORING_ACTIVE.get() {
                if let Ok(guard) = mutex.lock() {
                    if !*guard {
                        break;
                    }
                }
            }
            thread::sleep(Duration::from_millis(500));
        }
    });
}

#[tauri::command]
fn stop_background_monitoring() {
    if let Some(mutex) = BACKGROUND_MONITORING_ACTIVE.get() {
        if let Ok(mut guard) = mutex.lock() {
            *guard = false;
        }
    }
}

#[tauri::command]
fn show_alert_notification(app: tauri::AppHandle, alert_type: String, title: String, message: String) {
    show_notification(&app, &alert_type, &title, &message);
}

#[tauri::command]
fn show_distance_overlay(
    app: tauri::AppHandle,
    alert_type: String,
    title: String,
    message: String,
    severity: String,
    auto_dismiss_ms: u64,
) {
    let Some(overlay) = app.get_webview_window("overlay") else { return };

    // Center the overlay at the top of the primary monitor
    if let Ok(Some(monitor)) = overlay.primary_monitor() {
        let screen_w = monitor.size().width;
        let x = (screen_w.saturating_sub(460)) / 2;
        let _ = overlay.set_position(tauri::PhysicalPosition::new(x as i32, 30));
    }

    let _ = overlay.show();
    let _ = overlay.emit(
        "distance-overlay-show",
        serde_json::json!({
            "alertType": alert_type,
            "title": title,
            "message": message,
            "severity": severity,
            "autoDismissMs": auto_dismiss_ms
        }),
    );
}

#[tauri::command]
fn hide_distance_overlay(app: tauri::AppHandle) {
    if let Some(overlay) = app.get_webview_window("overlay") {
        let _ = overlay.hide();
    }
}

// ── Direct Windows brightness control ─────────────────────────────────────────
// Raw FFI into gdi32 / user32 — no PowerShell, no extra crate.
// ── Magnification API — most reliable full-screen color transform on Win10/11 ──
// MagSetFullscreenColorEffect operates at the compositor level, bypassing GPU
// driver gamma restrictions. This is the same mechanism Windows uses internally
// for Night Light and Ease-of-Access color filters.
#[cfg(windows)]
#[link(name = "magnification")]
extern "system" {
    fn MagInitialize() -> i32;
    fn MagSetFullscreenColorEffect(p_effect: *const f32) -> i32;
}

// ── GDI gamma — kept as fallback for brightness-only changes ──────────────────
#[cfg(windows)]
#[link(name = "gdi32")]
extern "system" {
    fn SetDeviceGammaRamp(hdc: isize, ramp: *const u16) -> i32;
}
#[cfg(windows)]
#[link(name = "user32")]
extern "system" {
    fn GetDC(hwnd: isize) -> isize;
    fn ReleaseDC(hwnd: isize, hdc: isize) -> i32;
}

/// Build a 5×5 MAGCOLOREFFECT matrix that shifts the display toward amber.
/// warmth 0 = identity (no shift), 100 = strong amber (blue −55%, green −15%).
/// Returns flat row-major [f32; 25] expected by MagSetFullscreenColorEffect.
#[cfg(windows)]
fn build_mag_warm_matrix(warmth: u32) -> [f32; 25] {
    let w = (warmth as f32 / 100.0).clamp(0.0, 1.0);
    let g = 1.0_f32 - w * 0.15;
    let b = 1.0_f32 - w * 0.55;
    // Row-major 5×5: diagonal entries control R/G/B/A scaling; last row = offsets.
    let mut m = [0.0f32; 25];
    m[0]  = 1.0; // R → R
    m[6]  = g;   // G → G
    m[12] = b;   // B → B
    m[18] = 1.0; // A → A
    m[24] = 1.0; // offset row identity
    m
}

/// Apply warmth color shift system-wide via the Magnification fullscreen API.
/// Works regardless of GPU driver gamma support.
#[cfg(windows)]
fn mag_set_warmth(warmth: u32) -> bool {
    let matrix = build_mag_warm_matrix(warmth);
    unsafe {
        MagInitialize();
        MagSetFullscreenColorEffect(matrix.as_ptr()) != 0
    }
}

/// GDI gamma ramp — brightness only (no colour shift), used for hardware backlight fallback.
#[cfg(windows)]
fn set_gdi_gamma(level: u32) -> bool {
    let f = (level as f64 / 100.0).clamp(0.1, 1.0);
    let mut ramp = [0u16; 768];
    for i in 0usize..256 {
        let v = (i as f64 / 255.0 * f * 65535.0).min(65535.0) as u16;
        ramp[i] = v;
        ramp[256 + i] = v;
        ramp[512 + i] = v;
    }
    unsafe {
        let hdc = GetDC(0);
        if hdc == 0 { return false; }
        let ok = SetDeviceGammaRamp(hdc, ramp.as_ptr()) != 0;
        ReleaseDC(0, hdc);
        ok
    }
}

/// Reset both MagFullscreen and GDI gamma to neutral (called on app exit / warmth off).
#[cfg(windows)]
fn reset_display_color() {
    let identity = build_mag_warm_matrix(0);
    unsafe {
        MagInitialize();
        MagSetFullscreenColorEffect(identity.as_ptr());
    }
    set_gdi_gamma(100);
}

/// WMI hardware backlight — works on laptop / integrated displays.
/// Uses the absolute path to Windows PowerShell 5.1 so PATH never matters,
/// and captures output so callers know whether it actually worked.
#[cfg(windows)]
fn set_wmi_brightness(level: u32) -> Result<(), String> {
    let cmd = format!(
        "$m=@(Get-WmiObject -Namespace root/wmi -Class WmiMonitorBrightnessMethods -EA Stop 2>&1); \
         if($m.Count -gt 0){{$m|ForEach-Object{{$_.WmiSetBrightness(1,{level})}};Write-Output 'ok'}} \
         else{{Write-Output 'no_monitors'}}"
    );
    let out = Command::new(r"C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe")
        .args(["-NonInteractive", "-WindowStyle", "Hidden", "-Command", &cmd])
        .output()
        .map_err(|e| format!("spawn:{e}"))?;

    let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
    let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();

    if stdout.contains("ok") {
        Ok(())
    } else {
        Err(format!("ps_out={stdout} ps_err={stderr}"))
    }
}

#[tauri::command]
fn set_screen_brightness(level: u32) -> String {
    let level = level.min(100);

    #[cfg(windows)]
    {
        // 1. GDI gamma ramp — immediate visual effect on all displays
        let gdi_ok = set_gdi_gamma(level);

        // 2. WMI hardware backlight — actual backlight on laptops
        let wmi_result = set_wmi_brightness(level);

        return format!(
            "gdi:{} wmi:{}",
            if gdi_ok { "ok" } else { "fail" },
            match &wmi_result {
                Ok(_) => "ok".to_string(),
                Err(e) => e.clone(),
            }
        );
    }

    #[cfg(not(windows))]
    "not_windows".to_string()
}

/// Combined brightness + color temperature command.
/// brightness: 0-100, warmth: 0-100 (0=neutral, 100=max amber).
/// Color shift uses MagSetFullscreenColorEffect (compositor-level, bypasses driver limits).
/// Brightness uses WMI hardware backlight + GDI gamma as visual fallback.
#[tauri::command]
fn set_display_profile(brightness: u32, warmth: u32) -> String {
    let brightness = brightness.min(100);
    let warmth = warmth.min(100);

    #[cfg(windows)]
    {
        // 1. Colour temperature via Magnification fullscreen API (most reliable)
        let mag_ok = mag_set_warmth(warmth);

        // 2. Brightness: WMI hardware backlight + GDI gamma as visual fallback
        let gdi_ok = set_gdi_gamma(brightness);
        let wmi_result = set_wmi_brightness(brightness);
        return format!(
            "mag:{} gdi:{} wmi:{}",
            if mag_ok { "ok" } else { "fail" },
            if gdi_ok { "ok" } else { "fail" },
            match &wmi_result {
                Ok(_) => "ok".to_string(),
                Err(e) => e.clone(),
            }
        );
    }

    #[cfg(not(windows))]
    "not_windows".to_string()
}

/// Reset display to neutral colours (call when warmth is disabled or app exits).
#[tauri::command]
fn reset_display_profile() -> String {
    #[cfg(windows)]
    {
        reset_display_color();
        return "reset:ok".to_string();
    }
    #[cfg(not(windows))]
    "not_windows".to_string()
}

#[tauri::command]
fn get_screen_brightness() -> u32 {
    #[cfg(windows)]
    {
        let out = Command::new(r"C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe")
            .args([
                "-NonInteractive",
                "-WindowStyle",
                "Hidden",
                "-Command",
                "$b=(Get-WmiObject -Namespace root/wmi -Class WmiMonitorBrightness -EA SilentlyContinue).CurrentBrightness; if($b -ne $null){$b}else{50}",
            ])
            .output();
        if let Ok(o) = out {
            if let Ok(v) = String::from_utf8_lossy(&o.stdout).trim().parse::<u32>() {
                return v.min(100);
            }
        }
    }
    50
}

fn bundled_python_candidates() -> Vec<PathBuf> {
    let mut candidates = Vec::new();

    if let Some(explicit) = std::env::var_os("HUMANGUARDIAN_PYTHON_EXE") {
        candidates.push(PathBuf::from(explicit));
    }

    if let Ok(exe) = std::env::current_exe() {
        if let Some(exe_dir) = exe.parent() {
            for base in [Some(exe_dir), exe_dir.parent(), exe_dir.parent().and_then(|p| p.parent())]
                .into_iter()
                .flatten()
            {
                for resource_root in [base.to_path_buf(), base.join("resources"), base.join("Resources")]
                    .into_iter()
                {
                    let mut candidate = resource_root;
                    candidate.push("packaging");
                    candidate.push("python-venv");
                    candidate.push("Scripts");
                    candidate.push("python.exe");
                    candidates.push(candidate);
                }
            }
        }
    }

    candidates
}

#[cfg(windows)]
fn get_last_input_tick() -> u32 {
    unsafe {
        let mut info = LASTINPUTINFO {
            cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32,
            dwTime: 0,
        };
        if GetLastInputInfo(&mut info).as_bool() {
            info.dwTime
        } else {
            0
        }
    }
}

#[cfg(not(windows))]
fn get_last_input_tick() -> u32 {
    0
}

#[cfg(windows)]
fn get_system_idle_seconds() -> u32 {
    let last = get_last_input_tick();
    if last == 0 {
        0
    } else {
        let tick_count = unsafe { GetTickCount() };
        tick_count.saturating_sub(last) / 1000
    }
}

#[cfg(not(windows))]
fn get_system_idle_seconds() -> u32 {
    0
}

#[cfg(windows)]
fn start_background_activity_tracker() {
    thread::spawn(|| {
        let mut screen_seconds = 0u32;
        let mut active_seconds = 0u32;
        let mut idle_seconds = 0u32;
        let mut interaction_count = 0u32;
        let mut last_input_tick = get_last_input_tick();

        loop {
            thread::sleep(Duration::from_secs(10));
            screen_seconds = screen_seconds.saturating_add(10);
            let idle = get_system_idle_seconds();
            if idle >= 60 {
                idle_seconds = idle_seconds.saturating_add(10);
            } else {
                active_seconds = active_seconds.saturating_add(10);
            }

            let current_input_tick = get_last_input_tick();
            if current_input_tick != 0 && current_input_tick != last_input_tick {
                interaction_count = interaction_count.saturating_add(1);
                last_input_tick = current_input_tick;
            }

            let window_title = active_window_title();
            let system_idle_sec = get_system_idle_seconds();
            let payload = serde_json::json!({
                "screen_seconds": screen_seconds,
                "active_seconds": active_seconds,
                "idle_seconds": idle_seconds,
                "interaction_count": interaction_count,
                "system_idle_sec": system_idle_sec,
                "active_window": window_title,
                "tick_seconds": 10,
            });

            let token = get_token();
            let _ = ureq::post("http://127.0.0.1:8000/activity/sync")
                .header("Authorization", format!("Bearer {}", token))
                .send_json(payload);
        }
    });
}

#[cfg(not(windows))]
fn start_background_activity_tracker() {
}

/// Background thread: polls /notifications/check every 60 s and fires native
/// Windows toast notifications — works even when the webview window is minimised
/// or the JavaScript event loop is throttled.
fn start_background_notification_poller() {
    thread::spawn(|| {
        // Wait for Python backend to start before first poll
        thread::sleep(Duration::from_secs(10));

        // Per-kind cooldown tracking (kind → last-fired epoch-seconds)
        let mut last_fired: std::collections::HashMap<String, u64> = std::collections::HashMap::new();

        // Cooldowns in seconds per reminder kind
        let cooldowns: std::collections::HashMap<&str, u64> = [
            ("eye", 5 * 60),
            ("posture", 4 * 60),
            ("fatigue", 6 * 60),
            ("stress", 6 * 60),
            ("water", 45 * 60),
            ("break", 25 * 60),
            ("movement", 10 * 60),
            ("vision", 4 * 60),
            ("baseline", 15 * 60),
            ("burnout", 20 * 60),
            ("wellness", 10 * 60),
            ("screen", 15 * 60),
            ("neck", 8 * 60),
            ("wrist", 10 * 60),
            ("focus", 20 * 60),
            ("late_night", 30 * 60),
            ("blue_light", 60 * 60),
            ("meeting", 15 * 60),
        ]
        .into_iter()
        .collect();

        let titles: std::collections::HashMap<&str, &str> = [
            ("eye", "Eye Health"),
            ("posture", "Posture Alert"),
            ("fatigue", "Fatigue Warning"),
            ("stress", "Stress Level"),
            ("water", "Hydration Reminder"),
            ("break", "Break Time"),
            ("movement", "Move Your Body"),
            ("vision", "Vision Protection"),
            ("baseline", "Wellness Trend"),
            ("burnout", "Burnout Risk"),
            ("wellness", "Wellness Check"),
            ("screen", "Screen Time"),
            ("neck", "Neck Posture"),
            ("wrist", "Wrist Strain"),
            ("focus", "Deep Focus"),
            ("late_night", "Late-Night Alert"),
            ("blue_light", "Blue Light Reminder"),
            ("meeting", "Meeting Fatigue"),
        ]
        .into_iter()
        .collect();

        loop {
            thread::sleep(Duration::from_secs(60));

            let token = get_token();
            let result = ureq::get("http://127.0.0.1:8000/notifications/check")
                .header("Authorization", format!("Bearer {}", token))
                .call();

            let body = match result {
                Ok(res) => res.into_body().read_json::<serde_json::Value>().ok(),
                Err(_) => None,
            };

            let reminders = match body.as_ref().and_then(|b| b.get("reminders")).and_then(|r| r.as_array()) {
                Some(arr) => arr.clone(),
                None => continue,
            };

            let now_secs = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_secs())
                .unwrap_or(0);

            for reminder in &reminders {
                let kind = reminder.get("kind").and_then(|v| v.as_str()).unwrap_or("wellness");
                let message = reminder.get("message").and_then(|v| v.as_str()).unwrap_or("Check your wellness.");

                let cooldown = *cooldowns.get(kind).unwrap_or(&(5 * 60));
                let last = *last_fired.get(kind).unwrap_or(&0);

                if now_secs.saturating_sub(last) >= cooldown {
                    last_fired.insert(kind.to_string(), now_secs);
                    let title = *titles.get(kind).unwrap_or(&"HumanGuardian Health Alert");

                    if let Some(app) = APP_HANDLE.get() {
                        use tauri_plugin_notification::NotificationExt;
                        let _ = app.notification().builder().title(title).body(message).show();
                    }
                }
            }
        }
    });
}

fn locate_bundled_python() -> Option<PathBuf> {
    bundled_python_candidates()
        .into_iter()
        .find(|path| path.is_file())
}

fn try_spawn_bundled_python() {
    let token = get_token();
    if let Some(venv_py) = locate_bundled_python() {
        match Command::new(venv_py)
            .env("HUMANGUARDIAN_API_TOKEN", token)
            .arg("-m")
            .arg("uvicorn")
            .arg("main:app")
            .arg("--host")
            .arg("127.0.0.1")
            .arg("--port")
            .arg("8000")
            .spawn()
        {
            Ok(child) => {
                println!("Spawned bundled python (pid={})", child.id());
                if let Some(mutex) = PYTHON_CHILD.get() {
                    if let Ok(mut guard) = mutex.lock() {
                        *guard = Some(child);
                    }
                }
            }
            Err(e) => eprintln!("Failed to spawn bundled python: {}", e),
        }
    } else {
        eprintln!(
            "Bundled python runtime not found; checked executable-relative candidates and HUMANGUARDIAN_PYTHON_EXE"
        );
    }
}

fn kill_python_backend() {
    if let Some(mutex) = PYTHON_CHILD.get() {
        if let Ok(mut guard) = mutex.lock() {
            if let Some(mut child) = guard.take() {
                println!("Killing bundled python (pid={})", child.id());
                let _ = child.kill();
            }
        }
    }
}

fn fetch_monitoring_paused() -> bool {
    let token = get_token();
    match ureq::get("http://127.0.0.1:8000/settings")
        .header("Authorization", format!("Bearer {}", token))
        .call()
    {
        Ok(res) => res
            .into_body()
            .read_json::<serde_json::Value>()
            .ok()
            .and_then(|body| body.get("monitoring_paused").and_then(|v| v.as_bool()))
            .unwrap_or(false),
        Err(_) => false,
    }
}

fn set_monitoring_paused(paused: bool) {
    let token = get_token();
    let payload = serde_json::json!({ "monitoring_paused": paused });
    let _ = ureq::post("http://127.0.0.1:8000/settings")
        .header("Authorization", format!("Bearer {}", token))
        .send_json(payload);
}

fn show_main_window(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
        return;
    }
    for (_, window) in app.webview_windows() {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
        break;
    }
}

fn show_notification(app: &tauri::AppHandle, _alert_type: &str, title: &str, message: &str) {
    // Use Tauri notification plugin
    use tauri_plugin_notification::NotificationExt;
    
    let body = format!("{}\n{}", title, message);
    let _ = app.notification().builder()
        .title(title)
        .body(&body)
        .show();
}

fn setup_tray(app: &tauri::AppHandle) -> tauri::Result<()> {
    let open_item = MenuItem::with_id(app, "tray-open", "Open HumanGuardian", true, None::<&str>)?;
    let pause_item = MenuItem::with_id(
        app,
        "tray-pause",
        "Pause / resume monitoring",
        true,
        None::<&str>,
    )?;
    let quit_item = MenuItem::with_id(app, "tray-quit", "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open_item, &pause_item, &quit_item])?;

    let Some(icon) = app.default_window_icon().cloned() else {
        eprintln!("Tray icon unavailable — skipping system tray");
        return Ok(());
    };

    let _tray = TrayIconBuilder::new()
        .icon(icon)
        .menu(&menu)
        .tooltip("HumanGuardian AI — running in background")
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "tray-open" => show_main_window(app),
            "tray-pause" => {
                let paused = fetch_monitoring_paused();
                let next = !paused;
                set_monitoring_paused(next);
                if next {
                    let _ = app.emit("tray-monitoring-pause", ());
                } else {
                    let _ = app.emit("tray-monitoring-resume", ());
                }
            }
            "tray-quit" => {
                kill_python_backend();
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main_window(tray.app_handle());
            }
        })
        .build(app)?;

    Ok(())
}

fn main() {
    let _ = PYTHON_CHILD.set(Mutex::new(None));

    try_spawn_bundled_python();

    start_background_activity_tracker();

    let app = tauri::Builder::default()
        .setup(|app| {
            let handle = app.handle().clone();
            let _ = APP_HANDLE.set(handle);
            setup_tray(app.handle())?;
            start_background_notification_poller();
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                let _ = window.hide();
                api.prevent_close();
            }
        })
        .plugin(tauri_plugin_notification::init())
        .plugin(
            tauri_plugin_autostart::Builder::new()
                .app_name("HumanGuardian AI")
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            get_active_window_title,
            get_api_token,
            start_background_monitoring,
            stop_background_monitoring,
            show_alert_notification,
            show_distance_overlay,
            hide_distance_overlay,
            set_screen_brightness,
            get_screen_brightness,
            set_display_profile,
            reset_display_profile
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|_app_handle, event| {
        if let tauri::RunEvent::ExitRequested { .. } = event {
            #[cfg(windows)]
            reset_display_color(); // restore neutral colours before quitting
            kill_python_backend();
        }
    });
}
