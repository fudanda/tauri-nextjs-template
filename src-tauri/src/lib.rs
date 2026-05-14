// Learn more about Tauri commands at https://tauri.app/develop/calling-rust/
use std::time::{SystemTime, UNIX_EPOCH};

mod vibevoice;

#[tauri::command]
fn greet() -> Result<String, String> {
  let now = SystemTime::now();
  let epoch_ms = now
    .duration_since(UNIX_EPOCH)
    .map_err(|err| format!("System clock is before UNIX_EPOCH: {err}"))?
    .as_millis();
  Ok(format!("Hello world from Rust! Current epoch: {epoch_ms}"))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  if let Err(err) = tauri::Builder::default()
    .manage(vibevoice::VibeVoiceState::default())
    .plugin(tauri_plugin_opener::init())
    .invoke_handler(tauri::generate_handler![
      greet,
      vibevoice::prepare_vibevoice_model,
      vibevoice::clone_vibevoice_voice
    ])
    .run(tauri::generate_context!())
  {
    eprintln!("error while running tauri application: {err}");
  }
}
