import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

import * as api from "../lib/api";
import { useI18n } from "../lib/i18n";
import {
  MAX_RATE,
  MIN_RATE,
  clampRate,
  configure,
  loadVoices,
  pickVoice,
  sortVoices,
  speak,
  subscribeVoices,
  voiceSnapshot,
  voiceTier,
} from "../lib/speech";
import {
  DEFAULT_EDGE_VOICE,
  EDGE_VOICES,
  type AudioCacheStats,
  type PronunciationAccent,
  type Settings as SettingsData,
  type SpeechEngine,
  type Voice,
} from "../lib/types";
import { IconChevronDown, IconRefresh } from "../ui/icons";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

interface Props {
  settings: SettingsData;
  onPatch: (fields: Partial<SettingsData>) => void;
}

/** 试听句：长短适中，含常见连读和一个多音节词，够听出嗓子之间的差别。 */
const SAMPLE = "The quick brown fox jumps over the lazy dog.";
/** 词典真人发音试听词：美音/英音差别明显。 */
const WORD_SAMPLE = "schedule";

/** 下拉里的显示名：把 macOS 的档位后缀换成当前界面语言。 */
function voiceLabel(voice: Voice, tiers: [string, string, string]): string {
  const tier = voiceTier(voice.name);
  const bare = voice.name.replace(/\s*\((premium|enhanced)\)\s*$/i, "");
  const quality = tier > 0 ? ` · ${tiers[tier]}` : "";
  return `${bare}${quality} (${voice.lang})`;
}

/**
 * 发音设置：挑嗓子、调语速、试听。
 *
 * 嗓子列表由 Rust 侧解析 `say -v '?'` 得来，不是 webview 那份——见
 * `src-tauri/src/speech.rs` 顶部。
 */
export function SpeechSection({ settings, onPatch }: Props) {
  const { t } = useI18n();
  const tiers: [string, string, string] = ["", t.voiceEnhanced, t.voicePremium];
  const all = useSyncExternalStore(subscribeVoices, voiceSnapshot);
  const [error, setError] = useState<string | null>(null);
  const [cacheStats, setCacheStats] = useState<AudioCacheStats>({ files: 0, bytes: 0 });
  const [cacheNotice, setCacheNotice] = useState<string | null>(null);
  const rate = clampRate(settings.speechRate);
  const fillPercent = ((rate - MIN_RATE) / (MAX_RATE - MIN_RATE)) * 100;

  const dictAudioEnabled = settings.dictAudioEnabled ?? true;
  const dictAccent: PronunciationAccent = settings.dictAccent ?? "us";
  const speechEngine: SpeechEngine = settings.speechEngine ?? "system";
  const edgeVoice = settings.edgeVoice || DEFAULT_EDGE_VOICE;

  const refreshCacheStats = useCallback(() => {
    void api.audioCacheStats().then(setCacheStats).catch(() => {});
  }, []);

  useEffect(() => {
    loadVoices();
    refreshCacheStats();
  }, [refreshCacheStats]);

  // 试听放的必须是表单里当前这套，不是已落盘那套，否则调完听不出变化。
  useEffect(() => {
    configure({
      voice: settings.voice,
      rate,
      dictAudio: dictAudioEnabled,
      accent: dictAccent,
      engine: speechEngine,
      edgeVoice,
    });
  }, [settings.voice, rate, dictAudioEnabled, dictAccent, speechEngine, edgeVoice]);

  const voices = sortVoices(all, "en-US");
  const auto = pickVoice(voices, "en-US");
  // 列表还没加载完时先别下结论，否则每次打开设置页都先弹一条「没有高品质嗓音」。
  const missingGoodVoice =
    voices.length > 0 && !voices.some((voice) => voiceTier(voice.name) > 0);

  const preview = () => {
    setError(null);
    setCacheNotice(null);
    void speak("settings-preview", SAMPLE)
      .then(refreshCacheStats)
      .catch((e) => setError(String(e)));
  };

  const previewWord = () => {
    setError(null);
    setCacheNotice(null);
    void speak("settings-preview-word", WORD_SAMPLE)
      .then(refreshCacheStats)
      .catch((e) => setError(String(e)));
  };

  const clearCache = async () => {
    setError(null);
    try {
      const cleared = await api.clearAudioCache();
      setCacheStats({ files: 0, bytes: 0 });
      setCacheNotice(t.audioCacheCleared(cleared.files, formatBytes(cleared.bytes)));
    } catch (e) {
      setError(String(e));
    }
  };

  const rescan = () => {
    setError(null);
    loadVoices(true);
  };

  return (
    <section className="settings-card">
      <h2>{t.speechHeading}</h2>
      <p className="muted">{t.speechDesc}</p>

      <label className="settings-capture-toggle">
        <input
          type="checkbox"
          checked={dictAudioEnabled}
          onChange={(e) => onPatch({ dictAudioEnabled: e.target.checked })}
        />
        <span>{t.dictAudioEnable}</span>
      </label>

      {dictAudioEnabled && (
        <div className="settings-capture-row">
          <label className="settings-capture-label" htmlFor="dict-accent">
            {t.dictAccentLabel}
          </label>
          <span className="select-field">
            <select
              id="dict-accent"
              value={dictAccent}
              onChange={(e) =>
                onPatch({ dictAccent: e.target.value as PronunciationAccent })
              }
            >
              <option value="us">{t.dictAccentUs}</option>
              <option value="uk">{t.dictAccentUk}</option>
            </select>
            <IconChevronDown className="select-field__arrow" />
          </span>
          <button type="button" onClick={previewWord}>
            {t.previewWord}
          </button>
        </div>
      )}

      <label className="inline inline--wide">
        {t.speechEngineLabel}
        <span className="select-field">
          <select
            value={speechEngine}
            onChange={(e) =>
              onPatch({ speechEngine: e.target.value as SpeechEngine })
            }
          >
            <option value="system">{t.speechEngineSystem}</option>
            <option value="edge">{t.speechEngineEdge}</option>
          </select>
          <IconChevronDown className="select-field__arrow" />
        </span>
      </label>

      {speechEngine === "edge" ? (
        <>
          <div className="settings-capture-row">
            <label className="settings-capture-label" htmlFor="edge-voice">
              {t.edgeVoiceLabel}
            </label>
            <span className="select-field">
              <select
                id="edge-voice"
                value={edgeVoice}
                onChange={(e) => onPatch({ edgeVoice: e.target.value })}
              >
                {EDGE_VOICES.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
              <IconChevronDown className="select-field__arrow" />
            </span>
            <button type="button" onClick={preview}>
              {t.previewVoice}
            </button>
          </div>
          <p className="muted">{t.edgeHint}</p>
        </>
      ) : (
        <label className="inline inline--wide">
          {t.voiceLabel}
          <span className="voice-field">
            <span className="select-field">
              <select
                value={settings.voice ?? ""}
                onChange={(e) => onPatch({ voice: e.target.value || null })}
              >
                <option value="">
                  {t.voiceAuto}
                  {auto ? ` (${voiceLabel(auto, tiers)})` : ""}
                </option>
                {voices.map((voice) => (
                  <option key={voice.name} value={voice.name}>
                    {voiceLabel(voice, tiers)}
                  </option>
                ))}
              </select>
              <IconChevronDown className="select-field__arrow" />
            </span>
            <button type="button" className="icon-btn" title={t.rescanVoices} onClick={rescan}>
              <IconRefresh />
            </button>
            <button type="button" onClick={preview}>
              {t.previewVoice}
            </button>
          </span>
        </label>
      )}

      <label className="inline inline--wide">
        {t.speechRateLabel}
        <span className="speech-rate">
          <input
            type="range"
            min={MIN_RATE}
            max={MAX_RATE}
            step={0.05}
            value={rate}
            onChange={(e) => onPatch({ speechRate: Number(e.target.value) })}
            // 原生 range 没法只给已选那段上色，把百分比交给 CSS 画渐变。
            style={{ "--fill": `${fillPercent}%` } as React.CSSProperties}
          />
          <span className="speech-rate__value">{rate.toFixed(2)}×</span>
        </span>
      </label>

      <div className="settings-capture-row">
        <span className="settings-capture-label">{t.audioCacheLabel}</span>
        <span className="muted">
          {t.audioCacheSummary(cacheStats.files, formatBytes(cacheStats.bytes))}
        </span>
        <button
          type="button"
          disabled={cacheStats.files === 0}
          onClick={() => void clearCache()}
        >
          {t.clearAudioCacheBtn}
        </button>
      </div>

      {cacheNotice && <p className="status status--ok">{cacheNotice}</p>}

      {error && <p className="status status--fail">{t.speakFailed(error)}</p>}

      {speechEngine === "system" && missingGoodVoice && (
        <p className="status status--fail">{t.missingGoodVoice}</p>
      )}
    </section>
  );
}
