use rfd::FileDialog;
use serde_json::{json, Value};
use std::{
    fs,
    net::{SocketAddr, TcpStream},
    path::{Path, PathBuf},
    process::{Command, Output},
    thread,
    time::Duration,
};
use sysinfo::{Pid, System};
use tauri::{AppHandle, Manager};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

fn is_project_root(path: &Path) -> bool {
    let package_path = path.join("package.json");
    let manager_path = path.join("scripts").join("services.mjs");
    if !package_path.is_file() || !manager_path.is_file() {
        return false;
    }
    fs::read_to_string(package_path)
        .ok()
        .and_then(|content| serde_json::from_str::<Value>(&content).ok())
        .and_then(|value| value.get("name").and_then(Value::as_str).map(str::to_owned))
        .as_deref() == Some("onecoreai-m")
}

fn config_file(app: &AppHandle) -> Result<PathBuf, String> {
    let directory = app.path().app_config_dir()
        .map_err(|error| format!("Cannot resolve application config directory: {error}"))?;
    fs::create_dir_all(&directory)
        .map_err(|error| format!("Cannot create application config directory: {error}"))?;
    Ok(directory.join("project-root.txt"))
}

fn discover_project_root() -> Option<PathBuf> {
    let mut candidates = Vec::new();
    if let Ok(current) = std::env::current_dir() {
        candidates.extend(current.ancestors().map(Path::to_path_buf));
    }
    if let Ok(executable) = std::env::current_exe() {
        if let Some(parent) = executable.parent() {
            candidates.extend(parent.ancestors().map(Path::to_path_buf));
        }
    }
    candidates.into_iter().find(|candidate| is_project_root(candidate))
}

fn read_project_root(app: &AppHandle) -> Result<Option<PathBuf>, String> {
    let file = config_file(app)?;
    if let Ok(value) = fs::read_to_string(file) {
        let path = PathBuf::from(value.trim());
        if is_project_root(&path) {
            return Ok(Some(path));
        }
    }
    Ok(discover_project_root())
}

fn save_project_root(app: &AppHandle, path: &Path) -> Result<String, String> {
    if !is_project_root(path) {
        return Err("Selected folder is not a OneCoreAI-M project root (package.json and scripts/services.mjs are required).".to_string());
    }
    let file = config_file(app)?;
    fs::write(file, path.to_string_lossy().as_bytes())
        .map_err(|error| format!("Cannot save project location: {error}"))?;
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
fn get_project_root(app: AppHandle) -> Result<Option<String>, String> {
    Ok(read_project_root(&app)?.map(|path| path.to_string_lossy().to_string()))
}

#[tauri::command]
fn set_project_root(app: AppHandle, path: String) -> Result<String, String> {
    save_project_root(&app, Path::new(&path))
}

#[tauri::command]
fn pick_project_root(app: AppHandle) -> Result<Option<String>, String> {
    let selected = FileDialog::new()
        .set_title("Select the OneCoreAI-M project folder")
        .pick_folder();
    match selected {
        Some(path) => save_project_root(&app, &path).map(Some),
        None => Ok(None),
    }
}

fn manager_output(root: &Path, args: &[&str]) -> Result<Output, String> {
    if !is_project_root(root) {
        return Err("Choose a valid OneCoreAI-M project folder first.".to_string());
    }
    let mut command = Command::new("node");
    command.arg("scripts/services.mjs").args(args).current_dir(root);
    #[cfg(windows)]
    command.creation_flags(0x08000000);
    command.output().map_err(|error| {
        format!("Could not run the service manager. Node.js 22.6+ must be installed and available in PATH: {error}")
    })
}

fn output_text(output: &Output) -> String {
    let stdout = String::from_utf8_lossy(&output.stdout);
    let stderr = String::from_utf8_lossy(&output.stderr);
    [stdout.trim(), stderr.trim()].into_iter().filter(|part| !part.is_empty()).collect::<Vec<_>>().join("\n")
}

#[tauri::command]
async fn run_service_action(
    app: AppHandle,
    action: String,
    service: Option<String>,
    verify: Option<bool>,
) -> Result<String, String> {
    let root = read_project_root(&app)?.ok_or_else(|| "Choose the OneCoreAI-M project folder first.".to_string())?;
    let allowed = ["start", "stop", "restart", "check", "test", "build", "verify"];
    if !allowed.contains(&action.as_str()) {
        return Err("Unsupported action.".to_string());
    }
    if let Some(name) = service.as_deref() {
        if !["main", "builder", "runtime"].contains(&name) {
            return Err("Unknown service. Use main, builder, or runtime.".to_string());
        }
        if !["start", "stop", "restart"].contains(&action.as_str()) {
            return Err("This action does not accept a service name.".to_string());
        }
    }
    let mut args = vec![action.as_str()];
    if let Some(name) = service.as_deref() { args.push(name); }
    if verify.unwrap_or(false) {
        if !["start", "restart"].contains(&action.as_str()) {
            return Err("Verification can be combined only with start or restart.".to_string());
        }
        args.push("--verify");
    }
    let owned = args.iter().map(|value| (*value).to_string()).collect::<Vec<_>>();
    tauri::async_runtime::spawn_blocking(move || {
        let refs = owned.iter().map(String::as_str).collect::<Vec<_>>();
        let output = manager_output(&root, &refs)?;
        let text = output_text(&output);
        if output.status.success() { Ok(if text.is_empty() { "Completed successfully.".to_string() } else { text }) }
        else { Err(if text.is_empty() { "Service manager exited with an error.".to_string() } else { text }) }
    }).await.map_err(|error| format!("Control task failed: {error}"))?
}

#[tauri::command]
fn open_control_panel() -> Result<(), String> {
    const URL: &str = "http://127.0.0.1:3130/ui/";
    let address = SocketAddr::from(([127, 0, 0, 1], 3130));
    TcpStream::connect_timeout(&address, Duration::from_secs(2))
        .map_err(|_| "Control panel is unavailable on port 3130. Start OneCoreAI-M and check the Preview Proxy log.".to_string())?;

    #[cfg(windows)]
    {
        let mut command = Command::new("cmd.exe");
        command.args(["/C", "start", "", URL]).creation_flags(0x08000000);
        command.spawn().map_err(|error| format!("Could not open the control panel in the browser: {error}"))?;
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open").arg(URL).spawn()
            .map_err(|error| format!("Could not open the control panel in the browser: {error}"))?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        Command::new("xdg-open").arg(URL).spawn()
            .map_err(|error| format!("Could not open the control panel in the browser: {error}"))?;
    }
    Ok(())
}

#[tauri::command]
async fn get_dashboard_data(app: AppHandle) -> Result<Value, String> {
    let root = read_project_root(&app)?.ok_or_else(|| "Choose the OneCoreAI-M project folder first.".to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        let status_output = manager_output(&root, &["status", "--json"])?;
        if !status_output.status.success() {
            return Err(output_text(&status_output));
        }
        let logs_output = manager_output(&root, &["logs", "--json"])?;
        let mut status: Value = serde_json::from_slice(&status_output.stdout)
            .map_err(|error| format!("Invalid status response: {error}"))?;
        let logs: Value = serde_json::from_slice(&logs_output.stdout)
            .unwrap_or_else(|_| json!({"logs": {}}));

        let mut system = System::new_all();
        thread::sleep(Duration::from_millis(200));
        system.refresh_all();
        if let Some(services) = status.get_mut("services").and_then(Value::as_array_mut) {
            for service in services {
                let pid = service.get("pid").and_then(Value::as_u64);
                let metrics = pid.and_then(|number| {
                    let process = system.process(Pid::from_u32(number as u32))?;
                    Some(json!({
                        "cpuPercent": process.cpu_usage(),
                        "memoryBytes": process.memory(),
                    }))
                }).unwrap_or_else(|| json!({"cpuPercent": null, "memoryBytes": null}));
                service["metrics"] = metrics;
            }
        }
        Ok(json!({
            "projectRoot": root.to_string_lossy().to_string(),
            "services": status.get("services").cloned().unwrap_or_else(|| json!([])),
            "logs": logs.get("logs").cloned().unwrap_or_else(|| json!({})),
        }))
    }).await.map_err(|error| format!("Dashboard refresh failed: {error}"))?
}

pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            get_project_root,
            set_project_root,
            pick_project_root,
            run_service_action,
            get_dashboard_data,
            open_control_panel
        ])
        .run(tauri::generate_context!())
        .expect("error while running OneCoreAI-M Control Center");
}
