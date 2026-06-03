use std::path::PathBuf;
use std::process::Command;

fn bundled_python_candidates() -> Vec<PathBuf> {
  let mut candidates = Vec::new();

  if let Some(explicit) = std::env::var_os("HUMANGUARDIAN_PYTHON_EXE") {
    candidates.push(PathBuf::from(explicit));
  }

  if let Ok(exe) = std::env::current_exe() {
    if let Some(exe_dir) = exe.parent() {
      // Probe a few likely Windows layouts: beside the exe, one level up, and under a resources dir.
      for base in [Some(exe_dir), exe_dir.parent(), exe_dir.parent().and_then(|p| p.parent())].into_iter().flatten() {
        for resource_root in [base.to_path_buf(), base.join("resources"), base.join("Resources")].into_iter() {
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

fn locate_bundled_python() -> Option<PathBuf> {
  bundled_python_candidates().into_iter().find(|path| path.is_file())
}

fn try_spawn_bundled_python() {
  if let Some(venv_py) = locate_bundled_python() {
    // Spawn the bundled interpreter to run the python service.
    // We intentionally do not wait on it; let it run independently.
    match Command::new(venv_py)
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
        // best-effort: detach on success
        println!("Spawned bundled python (pid={})", child.id());
      }
      Err(e) => {
        eprintln!("Failed to spawn bundled python: {}", e);
      }
    }
  } else {
    eprintln!("Bundled python runtime not found; checked executable-relative candidates and HUMANGUARDIAN_PYTHON_EXE");
  }
}

fn main() {
  // Try to start a bundled Python service if present. This is a best-effort attempt
  // for packaged installers that include a Python venv at `packaging/python-venv`.
  try_spawn_bundled_python();

  tauri::Builder::default()
    .run(tauri::generate_context!())
    .expect("error while running HumanGuardian AI");
}
