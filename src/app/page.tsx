"use client";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { useMemo, useState } from "react";

type DeviceOption = "auto" | "cpu" | "cuda:0";

interface PrepareVibeVoiceResponse {
  modelPath: string | null;
  device: string;
  reused: boolean;
}

interface CloneVibeVoiceResponse {
  filePath: string;
  durationSecs: number;
  sampleRate: number;
}

export default function Home() {
  const [modelPath, setModelPath] = useState("");
  const [device, setDevice] = useState<DeviceOption>("auto");
  const [text, setText] = useState(
    "你好，这是一段用于测试声音克隆效果的中文语音。",
  );
  const [language, setLanguage] = useState("zh");
  const [instruct, setInstruct] = useState("自然、清晰、接近日常说话。");
  const [maxTokens, setMaxTokens] = useState(180);
  const [temperature, setTemperature] = useState(0.7);
  const [cfgScale, setCfgScale] = useState(1.3);
  const [denoiseReference, setDenoiseReference] = useState(true);
  const [referenceFile, setReferenceFile] = useState<File | null>(null);
  const [referencePreviewUrl, setReferencePreviewUrl] = useState<string | null>(
    null,
  );
  const [output, setOutput] = useState<CloneVibeVoiceResponse | null>(null);
  const [status, setStatus] = useState("VibeVoice 模型尚未加载");
  const [error, setError] = useState<string | null>(null);
  const [isLoadingModel, setIsLoadingModel] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);

  const outputUrl = useMemo(
    () => (output ? convertFileSrc(output.filePath) : null),
    [output],
  );

  const onReferenceFileChange = (
    event: React.ChangeEvent<HTMLInputElement>,
  ): void => {
    const file = event.target.files?.[0] ?? null;
    setReferenceFile(file);
    setOutput(null);
    setError(null);

    if (referencePreviewUrl) {
      URL.revokeObjectURL(referencePreviewUrl);
    }

    setReferencePreviewUrl(file ? URL.createObjectURL(file) : null);
  };

  const loadModel = async (): Promise<void> => {
    setIsLoadingModel(true);
    setError(null);
    try {
      const response = await invoke<PrepareVibeVoiceResponse>(
        "prepare_vibevoice_model",
        {
          modelPath: modelPath.trim() || null,
          device,
        },
      );
      setStatus(
        response.reused
          ? `已复用 VibeVoice 模型 (${response.device})`
          : `已加载 VibeVoice 模型 (${response.device})`,
      );
    } catch (err) {
      setError(formatError(err));
      setStatus("VibeVoice 模型加载失败");
    } finally {
      setIsLoadingModel(false);
    }
  };

  const generateVoice = async (): Promise<void> => {
    setError(null);
    setOutput(null);

    if (!referenceFile) {
      setError("请先上传 3-10 秒的单人参考音频。");
      return;
    }

    if (!text.trim()) {
      setError("请输入要合成的文本。");
      return;
    }

    setIsGenerating(true);
    setStatus("正在生成声音克隆音频...");

    try {
      const bytes = Array.from(
        new Uint8Array(await referenceFile.arrayBuffer()),
      );
      const response = await invoke<CloneVibeVoiceResponse>(
        "clone_vibevoice_voice",
        {
          request: {
            text,
            referenceAudioBytes: bytes,
            language: language.trim() || null,
            instruct: instruct.trim() || null,
            maxTokens,
            temperature,
            cfgScale,
            denoiseReference,
          },
        },
      );
      setOutput(response);
      setStatus("声音克隆音频已生成");
    } catch (err) {
      setError(formatError(err));
      setStatus("声音克隆生成失败");
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <main className="min-h-screen bg-[#f7f8fb] text-[#15161a]">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-5 py-6 sm:px-8 lg:py-8">
        <header className="flex flex-col gap-2 border-b border-[#dadde6] pb-5">
          <p className="text-sm font-medium text-[#58606f]">
            any-tts / VibeVoice-1.5B
          </p>
          <h1 className="text-2xl font-semibold tracking-normal sm:text-3xl">
            声音克隆工作台
          </h1>
        </header>

        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
          <section className="flex flex-col gap-5">
            <Panel title="模型">
              <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_160px]">
                <Field label="本地模型路径">
                  <input
                    value={modelPath}
                    onChange={(event) => setModelPath(event.target.value)}
                    placeholder="留空时允许 any-tts 自动下载"
                    className={inputClassName}
                  />
                </Field>
                <Field label="设备">
                  <select
                    value={device}
                    onChange={(event) =>
                      setDevice(event.target.value as DeviceOption)
                    }
                    className={inputClassName}
                  >
                    <option value="auto">auto</option>
                    <option value="cpu">cpu</option>
                    <option value="cuda:0">cuda:0</option>
                  </select>
                </Field>
              </div>
              <button
                type="button"
                onClick={loadModel}
                disabled={isLoadingModel || isGenerating}
                className={primaryButtonClassName}
              >
                {isLoadingModel ? "加载中..." : "加载 VibeVoice 模型"}
              </button>
            </Panel>

            <Panel title="参考音频">
              <Field label="样音文件">
                <input
                  type="file"
                  accept="audio/wav,audio/mpeg,audio/mp3"
                  onChange={onReferenceFileChange}
                  className="w-full text-sm text-[#333844] file:mr-4 file:h-10 file:rounded-md file:border-0 file:bg-[#20242d] file:px-4 file:text-sm file:font-medium file:text-white hover:file:bg-[#343a48]"
                />
              </Field>
              {referencePreviewUrl ? (
                // biome-ignore lint/a11y/useMediaCaption: The uploaded reference clip is arbitrary user audio without timed captions.
                <audio className="w-full" controls src={referencePreviewUrl} />
              ) : null}
              <label className="flex items-center gap-3 text-sm text-[#333844]">
                <input
                  type="checkbox"
                  checked={denoiseReference}
                  onChange={(event) =>
                    setDenoiseReference(event.target.checked)
                  }
                  className="h-4 w-4 accent-[#2557d6]"
                />
                生成前清理参考音频
              </label>
            </Panel>

            <Panel title="合成参数">
              <Field label="中文文本">
                <textarea
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  rows={6}
                  className={`${inputClassName} resize-y`}
                />
              </Field>
              <div className="grid gap-4 md:grid-cols-2">
                <Field label="语言">
                  <input
                    value={language}
                    onChange={(event) => setLanguage(event.target.value)}
                    className={inputClassName}
                  />
                </Field>
                <Field label="最大 tokens">
                  <input
                    type="number"
                    min={1}
                    value={maxTokens}
                    onChange={(event) =>
                      setMaxTokens(Number(event.target.value))
                    }
                    className={inputClassName}
                  />
                </Field>
                <Field label="temperature">
                  <input
                    type="number"
                    min={0}
                    step={0.1}
                    value={temperature}
                    onChange={(event) =>
                      setTemperature(Number(event.target.value))
                    }
                    className={inputClassName}
                  />
                </Field>
                <Field label="cfg scale">
                  <input
                    type="number"
                    min={0}
                    step={0.1}
                    value={cfgScale}
                    onChange={(event) =>
                      setCfgScale(Number(event.target.value))
                    }
                    className={inputClassName}
                  />
                </Field>
              </div>
              <Field label="风格指令">
                <input
                  value={instruct}
                  onChange={(event) => setInstruct(event.target.value)}
                  className={inputClassName}
                />
              </Field>
              <button
                type="button"
                onClick={generateVoice}
                disabled={isLoadingModel || isGenerating}
                className={primaryButtonClassName}
              >
                {isGenerating ? "生成中..." : "生成克隆声音"}
              </button>
            </Panel>
          </section>

          <aside className="flex flex-col gap-5">
            <Panel title="状态">
              <p className="rounded-md bg-[#eef1f6] px-3 py-2 text-sm text-[#333844]">
                {status}
              </p>
              {error ? (
                <p className="rounded-md border border-[#f3b8b8] bg-[#fff1f1] px-3 py-2 text-sm text-[#9d2525]">
                  {error}
                </p>
              ) : null}
            </Panel>

            <Panel title="生成结果">
              {outputUrl ? (
                <div className="flex flex-col gap-3">
                  {/* biome-ignore lint/a11y/useMediaCaption: The generated speech transcript is the user-provided text shown in the synthesis form. */}
                  <audio className="w-full" controls src={outputUrl} />
                  <dl className="grid grid-cols-2 gap-3 text-sm">
                    <ResultItem
                      label="时长"
                      value={`${output?.durationSecs.toFixed(2)} 秒`}
                    />
                    <ResultItem
                      label="采样率"
                      value={`${output?.sampleRate ?? 0} Hz`}
                    />
                  </dl>
                </div>
              ) : (
                <p className="text-sm text-[#58606f]">
                  生成后的 WAV 会显示在这里。
                </p>
              )}
            </Panel>
          </aside>
        </div>
      </div>
    </main>
  );
}

const inputClassName =
  "min-h-10 w-full rounded-md border border-[#cfd4df] bg-white px-3 py-2 text-sm outline-none transition focus:border-[#2557d6] focus:ring-2 focus:ring-[#2557d6]/15";

const primaryButtonClassName =
  "inline-flex min-h-10 w-fit items-center justify-center rounded-md bg-[#2557d6] px-4 py-2 text-sm font-medium text-white transition hover:bg-[#1d46ad] disabled:cursor-not-allowed disabled:bg-[#aab4c7]";

function Panel({
  title,
  children,
}: Readonly<{ title: string; children: React.ReactNode }>) {
  return (
    <section className="flex flex-col gap-4 rounded-lg border border-[#dadde6] bg-white p-5 shadow-sm">
      <h2 className="text-base font-semibold text-[#15161a]">{title}</h2>
      {children}
    </section>
  );
}

function Field({
  label,
  children,
}: Readonly<{ label: string; children: React.ReactNode }>) {
  return (
    <div className="flex flex-col gap-2 text-sm font-medium text-[#333844]">
      <span>{label}</span>
      {children}
    </div>
  );
}

function ResultItem({
  label,
  value,
}: Readonly<{ label: string; value: string }>) {
  return (
    <div className="rounded-md bg-[#eef1f6] px-3 py-2">
      <dt className="text-xs text-[#58606f]">{label}</dt>
      <dd className="font-medium text-[#15161a]">{value}</dd>
    </div>
  );
}

function formatError(err: unknown): string {
  if (err instanceof Error) {
    return err.message;
  }
  return String(err);
}
