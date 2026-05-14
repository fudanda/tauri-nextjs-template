use std::{
  fs,
  path::PathBuf,
  sync::Mutex,
  time::{SystemTime, UNIX_EPOCH},
};

use any_tts::{
  load_model, AudioSamples, DenoiseOptions, DeviceSelection, ModelType, ReferenceAudio,
  SynthesisRequest, TtsConfig, TtsModel,
};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

struct CachedModel {
  key: ModelKey,
  model: Box<dyn TtsModel>,
}

#[derive(Clone, Eq, PartialEq)]
struct ModelKey {
  model_path: Option<String>,
  device: String,
}

#[derive(Default)]
pub struct VibeVoiceState {
  model: Mutex<Option<CachedModel>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrepareVibeVoiceResponse {
  model_path: Option<String>,
  device: String,
  reused: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CloneVibeVoiceResponse {
  file_path: String,
  duration_secs: f32,
  sample_rate: u32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CloneVibeVoiceRequest {
  text: String,
  reference_audio_bytes: Vec<u8>,
  language: Option<String>,
  instruct: Option<String>,
  max_tokens: Option<usize>,
  temperature: Option<f64>,
  cfg_scale: Option<f64>,
  denoise_reference: Option<bool>,
}

#[tauri::command]
pub fn prepare_vibevoice_model(
  state: tauri::State<'_, VibeVoiceState>,
  model_path: Option<String>,
  device: Option<String>,
) -> Result<PrepareVibeVoiceResponse, String> {
  let key = ModelKey {
    model_path: normalize_optional_text(model_path),
    device: normalize_device_label(device),
  };

  let mut cached = state
    .model
    .lock()
    .map_err(|_| "VibeVoice model cache is unavailable".to_string())?;

  if cached.as_ref().is_some_and(|entry| entry.key == key) {
    return Ok(PrepareVibeVoiceResponse {
      model_path: key.model_path,
      device: key.device,
      reused: true,
    });
  }

  let mut config =
    TtsConfig::new(ModelType::VibeVoice).with_device(parse_device_selection(&key.device)?);

  if let Some(model_path) = key.model_path.as_deref() {
    config = config.with_model_path(model_path);
  }

  let model = load_model(config).map_err(|err| format!("Failed to load VibeVoice model: {err}"))?;
  *cached = Some(CachedModel {
    key: key.clone(),
    model,
  });

  Ok(PrepareVibeVoiceResponse {
    model_path: key.model_path,
    device: key.device,
    reused: false,
  })
}

#[tauri::command]
pub fn clone_vibevoice_voice(
  app: AppHandle,
  state: tauri::State<'_, VibeVoiceState>,
  request: CloneVibeVoiceRequest,
) -> Result<CloneVibeVoiceResponse, String> {
  let text = request.text.trim();
  if text.is_empty() {
    return Err("Text is required".to_string());
  }
  if request.reference_audio_bytes.is_empty() {
    return Err("Reference audio is required".to_string());
  }

  let reference_audio = decode_reference_audio(
    &request.reference_audio_bytes,
    request.denoise_reference.unwrap_or(false),
  )?;

  let mut synthesis_request = SynthesisRequest::new(text).with_reference_audio(reference_audio);
  if let Some(language) = normalize_optional_text(request.language) {
    synthesis_request = synthesis_request.with_language(language);
  }
  if let Some(instruct) = normalize_optional_text(request.instruct) {
    synthesis_request = synthesis_request.with_instruct(instruct);
  }
  if let Some(max_tokens) = request.max_tokens.filter(|value| *value > 0) {
    synthesis_request = synthesis_request.with_max_tokens(max_tokens);
  }
  if let Some(temperature) = request.temperature.filter(|value| value.is_finite()) {
    synthesis_request = synthesis_request.with_temperature(temperature);
  }
  if let Some(cfg_scale) = request.cfg_scale.filter(|value| value.is_finite()) {
    synthesis_request = synthesis_request.with_cfg_scale(cfg_scale);
  }

  let audio = {
    let cached = state
      .model
      .lock()
      .map_err(|_| "VibeVoice model cache is unavailable".to_string())?;
    let model = cached
      .as_ref()
      .ok_or_else(|| "Load the VibeVoice model before generating audio".to_string())?;
    model
      .model
      .synthesize(&synthesis_request)
      .map_err(|err| format!("VibeVoice synthesis failed: {err}"))?
  };

  let output_path = output_wav_path(&app)?;
  audio
    .save_wav(&output_path)
    .map_err(|err| format!("Failed to save generated WAV: {err}"))?;

  Ok(CloneVibeVoiceResponse {
    file_path: output_path.to_string_lossy().into_owned(),
    duration_secs: audio.duration_secs(),
    sample_rate: audio.sample_rate,
  })
}

fn decode_reference_audio(bytes: &[u8], denoise: bool) -> Result<ReferenceAudio, String> {
  let audio = if denoise {
    AudioSamples::denoise_audio_bytes(bytes, DenoiseOptions::default())
  } else {
    AudioSamples::from_audio_bytes(bytes)
  }
  .map_err(|err| format!("Failed to decode reference audio: {err}"))?;

  if audio.is_empty() {
    return Err("Reference audio did not contain speech samples".to_string());
  }

  Ok(ReferenceAudio::new(audio.samples, audio.sample_rate))
}

fn output_wav_path(app: &AppHandle) -> Result<PathBuf, String> {
  let output_dir = app
    .path()
    .app_cache_dir()
    .map_err(|err| format!("Failed to resolve app cache directory: {err}"))?
    .join("vibevoice");

  fs::create_dir_all(&output_dir)
    .map_err(|err| format!("Failed to create output directory: {err}"))?;

  let timestamp_ms = SystemTime::now()
    .duration_since(UNIX_EPOCH)
    .map_err(|err| format!("System clock is before UNIX_EPOCH: {err}"))?
    .as_millis();

  Ok(output_dir.join(format!("vibevoice-clone-{timestamp_ms}.wav")))
}

fn normalize_optional_text(value: Option<String>) -> Option<String> {
  value
    .map(|value| value.trim().to_string())
    .filter(|value| !value.is_empty())
}

fn normalize_device_label(device: Option<String>) -> String {
  normalize_optional_text(device).unwrap_or_else(|| "auto".to_string())
}

fn parse_device_selection(value: &str) -> Result<DeviceSelection, String> {
  if value.eq_ignore_ascii_case("auto") {
    return Ok(DeviceSelection::Auto);
  }
  if value.eq_ignore_ascii_case("cpu") {
    return Ok(DeviceSelection::Cpu);
  }
  if value.eq_ignore_ascii_case("cuda") {
    return Ok(DeviceSelection::Cuda(0));
  }
  if let Some(ordinal) = value.strip_prefix("cuda:") {
    let ordinal = ordinal
      .parse::<usize>()
      .map_err(|_| format!("Invalid CUDA device: {value}"))?;
    return Ok(DeviceSelection::Cuda(ordinal));
  }

  Err("Device must be auto, cpu, cuda, or cuda:N".to_string())
}
