import { invoke } from "@tauri-apps/api/core";

import type {
  AudioCacheStats,
  ChatMessage,
  EudicWordbook,
  ExportBackupOutcome,
  ImportBackupOutcome,
  InstallOutcome,
  PromptTemplate,
  TemplateIssue,
  TemplateKind,
  TemplateProbe,
  LookupDetail,
  LookupPayload,
  LookupSummary,
  Provider,
  Settings,
  SyncOutcome,
  SyncPingResult,
  UpdateInfo,
  Voice,
  WordStatus,
} from "./types";

export const getSettings = () => invoke<Settings>("get_settings");

export const saveSettings = (settings: Settings) =>
  invoke<void>("save_settings", { settings });

export const settingsFilePath = () => invoke<string>("settings_file_path");

export const exportBackup = (includeSecrets: boolean) =>
  invoke<ExportBackupOutcome | null>("export_backup", { includeSecrets });

export const importBackup = (raw: string, replace: boolean) =>
  invoke<ImportBackupOutcome>("import_backup", { raw, replace });

export const revealInFinder = (path: string) =>
  invoke<void>("reveal_in_finder", { path });

export const testProvider = (provider: Provider, model: string) =>
  invoke<string>("test_provider", { provider, model });

export const listModels = (provider: Provider) =>
  invoke<string[]>("list_models", { provider });

export const takePendingLookup = () =>
  invoke<LookupPayload | null>("take_pending_lookup");

export const explain = (
  streamId: string,
  lookupId: string,
  text: string,
  context: string | null,
) => invoke<void>("explain", { streamId, lookupId, text, context });

export const chatTurn = (streamId: string, messages: ChatMessage[]) =>
  invoke<void>("chat_turn", { streamId, messages });

export const builtinTemplates = () =>
  invoke<PromptTemplate[]>("builtin_templates");

export const templateVariables = () => invoke<string[]>("template_variables");

export const checkTemplate = (kind: TemplateKind, body: string) =>
  invoke<TemplateIssue[]>("check_template", { kind, body });

export const probeTemplate = (kind: TemplateKind, body: string) =>
  invoke<TemplateProbe>("probe_template", { kind, body });

export const historyList = (
  limit: number,
  offset: number,
  query: string | null,
  starredOnly = false,
) => invoke<LookupSummary[]>("history_list", { limit, offset, query, starredOnly });

export const historyGet = (id: string) =>
  invoke<LookupDetail | null>("history_get", { id });

export const historySetStarred = (text: string, starred: boolean) =>
  invoke<void>("history_set_starred", { text, starred });

export const historyWordStatus = (text: string) =>
  invoke<WordStatus>("history_word_status", { text });

export const eudicListWordbooks = (token: string) =>
  invoke<EudicWordbook[]>("eudic_list_wordbooks", { token });

export const eudicAddWord = (word: string) =>
  invoke<void>("eudic_add_word", { word });

export const syncTest = (workerUrl: string, token: string) =>
  invoke<SyncPingResult>("sync_test", { workerUrl, token });

export const syncNow = () => invoke<SyncOutcome>("sync_now");

export const historyAppendTurn = (lookupId: string, role: string, content: string) =>
  invoke<void>("history_append_turn", { lookupId, role, content });

export const historyDelete = (id: string) => invoke<void>("history_delete", { id });

export const historyClear = () => invoke<void>("history_clear");

export const installPopclipExtension = () =>
  invoke<InstallOutcome>("install_popclip_extension");

export const popclipInstalled = () => invoke<boolean>("popclip_installed");

export const accessibilityTrusted = () => invoke<boolean>("accessibility_trusted");

export const requestAccessibilityPermission = () =>
  invoke<boolean>("request_accessibility_permission");

export const openAccessibilitySettings = () =>
  invoke<void>("open_accessibility_settings");

export const shortcutError = () => invoke<string | null>("shortcut_error");

export const openSettings = () => invoke<void>("open_settings");

export const openMain = () => invoke<void>("open_main");

export const closeSettings = () => invoke<void>("close_settings");

export const dismissMain = () => invoke<void>("dismiss_main");

export const listVoices = () => invoke<Voice[]>("list_voices");

/** 念完（或被打断）才 resolve，前端靠它决定喇叭何时熄灭。 */
export const speak = (
  text: string,
  voice: string | null,
  rate: number,
  dictAudio = true,
  accent: "us" | "uk" = "us",
  engine: "system" | "edge" = "system",
  edgeVoice?: string,
) => invoke<void>("speak", { text, voice, rate, dictAudio, accent, engine, edgeVoice });

export const stopSpeaking = () => invoke<void>("stop_speaking");

export const audioCacheStats = () => invoke<AudioCacheStats>("audio_cache_stats");

export const clearAudioCache = () => invoke<AudioCacheStats>("clear_audio_cache");

export const appVersion = () => invoke<string>("app_version");

export const checkUpdate = () => invoke<UpdateInfo>("check_update");
