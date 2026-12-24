import { useCallback, useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";

import * as api from "../lib/api";
import { setUiLanguage, useI18n } from "../lib/i18n";
import type {
  ChainLookupMode,
  Provider,
  RoleBinding,
  Settings as SettingsData,
  UiLanguage,
} from "../lib/types";
import {
  DEFAULT_CAPTURE_SHORTCUT,
  DEFAULT_EDGE_VOICE,
  DEFAULT_TOGGLE_SHORTCUT,
  PROTOCOL_DEFAULT_BASE_URL,
} from "../lib/types";
import {
  IconChevronDown,
  IconCopy,
  IconGear,
  IconInfo,
  IconKeyboard,
  IconPrompt,
  IconSparkles,
  IconSpeaker,
} from "../ui/icons";
import { AboutSection } from "./AboutSection";
import { BackupSection } from "./BackupSection";
import { CaptureSection } from "./CaptureSection";
import { EudicSection } from "./EudicSection";
import {
  ModelActionButtons,
  ModelStatusBanner,
  type ModelActionStatus,
  type ModelLoadResult,
} from "./ModelActions";
import { ModelCombobox } from "./ModelCombobox";
import { PromptSection } from "./PromptSection";
import { ProviderEditor } from "./ProviderEditor";
import { SpeechSection } from "./SpeechSection";
import { SyncSection } from "./SyncSection";
import "./settings.css";

const EMPTY: SettingsData = {
  providers: [],
  fast: null,
  chat: null,
  port: 8765,
  nativeLanguage: "中文",
  templates: [],
  activeExplain: null,
  activeWord: null,
  activeSentence: null,
  activeTranslate: null,
  activeChat: null,
  voice: null,
  speechRate: 1,
  dictAudioEnabled: true,
  dictAccent: "us",
  speechEngine: "system",
  edgeVoice: DEFAULT_EDGE_VOICE,
  shortcutEnabled: false,
  captureShortcut: DEFAULT_CAPTURE_SHORTCUT,
  toggleShortcutEnabled: false,
  toggleShortcut: DEFAULT_TOGGLE_SHORTCUT,
  eudic: { token: "", wordbookId: "" },
  sync: { workerUrl: "", token: "" },
  chainLookupMode: "followUp",
  uiLanguage: "system",
  autoCheckUpdate: true,
};

const IDLE_ACTION: ModelActionStatus = { kind: "idle" };
type RoleKey = "fast" | "chat";
type SettingsTab = "models" | "capture" | "prompts" | "speech" | "general" | "about";

const NAV_ITEM_DEFS: {
  id: SettingsTab;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: "models", icon: IconSparkles },
  { id: "capture", icon: IconKeyboard },
  { id: "prompts", icon: IconPrompt },
  { id: "speech", icon: IconSpeaker },
  { id: "general", icon: IconGear },
  { id: "about", icon: IconInfo },
];

export interface ModelCacheEntry {
  fingerprint: string;
  models: string[];
}

export function providerModelFingerprint(provider: Provider): string {
  return JSON.stringify([provider.protocol, provider.baseUrl.trim(), provider.apiKey]);
}

export function getCachedModels(
  entry: ModelCacheEntry | undefined,
  provider: Provider,
  force: boolean,
): string[] | null {
  if (force || !entry || entry.fingerprint !== providerModelFingerprint(provider)) {
    return null;
  }
  return entry.models;
}

export function canCommitModelRequest(
  provider: Provider | undefined,
  requestFingerprint: string,
): boolean {
  return !!provider && providerModelFingerprint(provider) === requestFingerprint;
}

export function isLatestModelRequest(currentVersion: number, requestVersion: number): boolean {
  return currentVersion === requestVersion;
}

export function isCurrentProviderGeneration(
  currentGeneration: number | undefined,
  requestGeneration: number,
): boolean {
  return (currentGeneration ?? 0) === requestGeneration;
}

export function changeRoleProvider(
  binding: RoleBinding | null,
  providerId: string,
): RoleBinding | null {
  if (!providerId) return null;
  return {
    providerId,
    model: binding?.providerId === providerId ? binding.model : "",
  };
}

export function Settings() {
  const { t } = useI18n();
  const [activeTab, setActiveTab] = useState<SettingsTab>("models");
  const [settings, setSettings] = useState<SettingsData>(EMPTY);
  const [savedSnapshot, setSavedSnapshot] = useState<string | null>(null);
  const [modelCache, setModelCache] = useState<Record<string, ModelCacheEntry>>({});
  const [roleStatus, setRoleStatus] = useState<Record<RoleKey, ModelActionStatus>>({
    fast: IDLE_ACTION,
    chat: IDLE_ACTION,
  });
  const [filePath, setFilePath] = useState("");
  const [saved, setSaved] = useState<
    { kind: "ok"; at: number } | { kind: "fail"; error: string; at: number } | null
  >(null);
  const [copiedPath, setCopiedPath] = useState(false);
  /** 已落盘的端口。取词 section 据此判断表单里的端口改了还没保存 */
  const [savedPort, setSavedPort] = useState<number | null>(null);
  const [savedShortcut, setSavedShortcut] = useState<{
    enabled: boolean;
    shortcut: string;
    toggleEnabled: boolean;
    toggleShortcut: string;
  } | null>(null);
  const [savedEudic, setSavedEudic] = useState<SettingsData["eudic"] | null>(null);
  const [savedSync, setSavedSync] = useState<SettingsData["sync"] | null>(null);

  const settingsRef = useRef(settings);
  const modelCacheRef = useRef(modelCache);
  const modelRequests = useRef(new Map<string, Promise<ModelLoadResult>>());
  const providerGeneration = useRef<Record<string, number>>({});
  const providerRequestVersion = useRef<Record<string, number>>({});
  const roleOperation = useRef<Record<RoleKey, number>>({ fast: 0, chat: 0 });

  settingsRef.current = settings;
  modelCacheRef.current = modelCache;

  const replaceSettings = (next: SettingsData) => {
    settingsRef.current = next;
    setSettings(next);
    setSaved(null);
  };

  const patch = (fields: Partial<SettingsData>) => {
    if (fields.uiLanguage !== undefined) {
      setUiLanguage(fields.uiLanguage);
    }
    replaceSettings({ ...settingsRef.current, ...fields });
  };

  const invalidateRoleStatus = (role: RoleKey) => {
    roleOperation.current[role] += 1;
    setRoleStatus((prev) => ({ ...prev, [role]: IDLE_ACTION }));
  };

  /** 从磁盘读一遍。「取消」复用它——丢弃改动就是回到落盘的那一份。 */
  const load = useCallback(() => {
    void api.getSettings().then((loaded) => {
      settingsRef.current = loaded;
      setSettings(loaded);
      setUiLanguage(loaded.uiLanguage ?? "system");
      setSavedSnapshot(JSON.stringify(loaded));
      setSavedPort(loaded.port);
      setSavedShortcut({
        enabled: loaded.shortcutEnabled,
        shortcut: loaded.captureShortcut,
        toggleEnabled: loaded.toggleShortcutEnabled,
        toggleShortcut: loaded.toggleShortcut,
      });
      setSavedEudic(loaded.eudic);
      setSavedSync(loaded.sync ?? { workerUrl: "", token: "" });
      setSaved(null);
      roleOperation.current.fast += 1;
      roleOperation.current.chat += 1;
      setRoleStatus({ fast: IDLE_ACTION, chat: IDLE_ACTION });
    });
  }, []);

  useEffect(() => {
    load();
    void api.settingsFilePath().then(setFilePath);
  }, [load]);

  const loadModels = useCallback(
    async (provider: Provider, force: boolean): Promise<ModelLoadResult> => {
      const cached = getCachedModels(modelCacheRef.current[provider.id], provider, force);
      if (cached !== null) return { models: cached, source: "cache" };

      const fingerprint = providerModelFingerprint(provider);
      const requestKey = JSON.stringify([provider.id, fingerprint]);
      if (!force) {
        const running = modelRequests.current.get(requestKey);
        if (running) return running;
      }

      const generation = providerGeneration.current[provider.id] ?? 0;
      const requestVersion = (providerRequestVersion.current[provider.id] ?? 0) + 1;
      providerRequestVersion.current[provider.id] = requestVersion;
      const request = api.listModels(provider).then((models) => {
        const currentProvider = settingsRef.current.providers.find((p) => p.id === provider.id);
        if (
          isCurrentProviderGeneration(
            providerGeneration.current[provider.id],
            generation,
          ) &&
          isLatestModelRequest(
            providerRequestVersion.current[provider.id],
            requestVersion,
          ) &&
          canCommitModelRequest(currentProvider, fingerprint)
        ) {
          const nextCache = {
            ...modelCacheRef.current,
            [provider.id]: { fingerprint, models },
          };
          modelCacheRef.current = nextCache;
          setModelCache(nextCache);
        }
        return { models, source: "network" as const };
      });

      modelRequests.current.set(requestKey, request);
      try {
        return await request;
      } finally {
        if (modelRequests.current.get(requestKey) === request) {
          modelRequests.current.delete(requestKey);
        }
      }
    },
    [],
  );

  const addProvider = () => {
    patch({
      providers: [
        ...settingsRef.current.providers,
        {
          id: crypto.randomUUID(),
          name: "",
          protocol: "openai",
          baseUrl: PROTOCOL_DEFAULT_BASE_URL.openai,
          apiKey: "",
          maxTokens: null,
        },
      ],
    });
  };

  const updateProvider = (nextProvider: Provider) => {
    const previous = settingsRef.current.providers.find((p) => p.id === nextProvider.id);
    const connectionChanged =
      !!previous &&
      providerModelFingerprint(previous) !== providerModelFingerprint(nextProvider);
    const testSettingsChanged =
      connectionChanged || (!!previous && previous.maxTokens !== nextProvider.maxTokens);

    if (connectionChanged) {
      providerGeneration.current[nextProvider.id] =
        (providerGeneration.current[nextProvider.id] ?? 0) + 1;
      const nextCache = { ...modelCacheRef.current };
      delete nextCache[nextProvider.id];
      modelCacheRef.current = nextCache;
      setModelCache(nextCache);
      if (settingsRef.current.fast?.providerId === nextProvider.id) {
        invalidateRoleStatus("fast");
      }
      if (settingsRef.current.chat?.providerId === nextProvider.id) {
        invalidateRoleStatus("chat");
      }
    } else if (testSettingsChanged) {
      if (
        settingsRef.current.fast?.providerId === nextProvider.id &&
        roleStatus.fast.kind !== "idle" &&
        roleStatus.fast.action === "test"
      ) {
        invalidateRoleStatus("fast");
      }
      if (
        settingsRef.current.chat?.providerId === nextProvider.id &&
        roleStatus.chat.kind !== "idle" &&
        roleStatus.chat.action === "test"
      ) {
        invalidateRoleStatus("chat");
      }
    }

    patch({
      providers: settingsRef.current.providers.map((provider) =>
        provider.id === nextProvider.id ? nextProvider : provider,
      ),
    });
  };

  const removeProvider = (id: string) => {
    // 角色绑定指向被删的 provider 就一并清掉，避免存下悬空引用。
    providerGeneration.current[id] = (providerGeneration.current[id] ?? 0) + 1;
    const nextCache = { ...modelCacheRef.current };
    delete nextCache[id];
    modelCacheRef.current = nextCache;
    setModelCache(nextCache);
    if (settingsRef.current.fast?.providerId === id) invalidateRoleStatus("fast");
    if (settingsRef.current.chat?.providerId === id) invalidateRoleStatus("chat");
    patch({
      providers: settingsRef.current.providers.filter((provider) => provider.id !== id),
      fast: settingsRef.current.fast?.providerId === id ? null : settingsRef.current.fast,
      chat: settingsRef.current.chat?.providerId === id ? null : settingsRef.current.chat,
    });
  };

  useEffect(() => {
    document.title = t.settingsWindowTitle;
    void getCurrentWindow().setTitle(t.settingsWindowTitle).catch(() => {});
  }, [t.settingsWindowTitle]);

  const save = async () => {
    const snapshot = settingsRef.current;
    try {
      await api.saveSettings(snapshot);
      if (settingsRef.current === snapshot) {
        setSaved({ kind: "ok", at: Date.now() });
        setSavedSnapshot(JSON.stringify(snapshot));
        setSavedPort(snapshot.port);
        setSavedShortcut({
          enabled: snapshot.shortcutEnabled,
          shortcut: snapshot.captureShortcut,
          toggleEnabled: snapshot.toggleShortcutEnabled,
          toggleShortcut: snapshot.toggleShortcut,
        });
        setSavedEudic(snapshot.eudic);
        setSavedSync(snapshot.sync);
      }
    } catch (e) {
      if (settingsRef.current === snapshot) {
        setSaved({ kind: "fail", error: String(e), at: Date.now() });
      }
    }
  };

  const runRoleModelLoad = async (role: RoleKey, provider: Provider, force: boolean) => {
    const operation = roleOperation.current[role] + 1;
    roleOperation.current[role] = operation;
    setRoleStatus((prev) => ({
      ...prev,
      [role]: { kind: "loading", action: "models" },
    }));

    try {
      const { models } = await loadModels(provider, force);
      if (
        roleOperation.current[role] !== operation ||
        settingsRef.current[role]?.providerId !== provider.id
      ) {
        return;
      }
      setRoleStatus((prev) => ({
        ...prev,
        [role]: models.length
          ? {
              kind: "success",
              action: "models",
              message: t.modelsLoaded(models.length),
            }
          : {
              kind: "error",
              action: "models",
              message: t.modelsEmpty,
            },
      }));
    } catch (e) {
      if (roleOperation.current[role] !== operation) return;
      setRoleStatus((prev) => ({
        ...prev,
        [role]: {
          kind: "error",
          action: "models",
          message: t.modelsFailed(String(e)),
        },
      }));
    }
  };

  const runRoleTest = async (role: RoleKey, provider: Provider, modelValue: string) => {
    const model = modelValue.trim();
    if (!model) {
      invalidateRoleStatus(role);
      setRoleStatus((prev) => ({
        ...prev,
        [role]: {
          kind: "error",
          action: "test",
          message: t.fillModelFirst,
        },
      }));
      return;
    }

    const operation = roleOperation.current[role] + 1;
    roleOperation.current[role] = operation;
    setRoleStatus((prev) => ({
      ...prev,
      [role]: { kind: "loading", action: "test" },
    }));
    try {
      const reply = await api.testProvider(provider, model);
      if (
        roleOperation.current[role] !== operation ||
        settingsRef.current[role]?.providerId !== provider.id ||
        settingsRef.current[role]?.model.trim() !== model
      ) {
        return;
      }
      setRoleStatus((prev) => ({
        ...prev,
        [role]: {
          kind: "success",
          action: "test",
          message: t.testSuccess(reply),
        },
      }));
    } catch (e) {
      if (roleOperation.current[role] !== operation) return;
      setRoleStatus((prev) => ({
        ...prev,
        [role]: {
          kind: "error",
          action: "test",
          message: t.testFailed(String(e)),
        },
      }));
    }
  };

  const handleRoleProviderChange = (
    role: RoleKey,
    binding: RoleBinding | null,
    providerId: string,
  ) => {
    const nextBinding = changeRoleProvider(binding, providerId);
    invalidateRoleStatus(role);
    patch(role === "fast" ? { fast: nextBinding } : { chat: nextBinding });

    if (nextBinding && nextBinding.providerId !== binding?.providerId) {
      const provider = settingsRef.current.providers.find(
        (candidate) => candidate.id === nextBinding.providerId,
      );
      if (provider) void runRoleModelLoad(role, provider, false);
    }
  };

  const handleRoleModelChange = (
    role: RoleKey,
    binding: RoleBinding,
    model: string,
  ) => {
    const status = roleStatus[role];
    if (status.kind !== "idle" && status.action === "test") {
      invalidateRoleStatus(role);
    }
    const nextBinding = { ...binding, model };
    patch(role === "fast" ? { fast: nextBinding } : { chat: nextBinding });
  };

  const modelsForProvider = (provider: Provider): string[] =>
    getCachedModels(modelCache[provider.id], provider, false) ?? [];

  const roleRow = (role: RoleKey, label: string, hint: string, binding: RoleBinding | null) => {
    const provider = binding
      ? settings.providers.find((candidate) => candidate.id === binding.providerId)
      : undefined;
    const models = provider ? modelsForProvider(provider) : [];
    return (
      <div className="role">
        <div className="role__label">
          <strong>{label}</strong>
          <small>{hint}</small>
        </div>
        <div className="role__controls">
          <span className="select-field role__provider">
            <select
              value={binding?.providerId ?? ""}
              onChange={(e) => handleRoleProviderChange(role, binding, e.target.value)}
            >
              {/* 只在还没绑的时候当占位。绑好之后列表里只剩真实厂商，
                  不留一个选了会把绑定清掉的空项。 */}
              {!binding && <option value="">{t.unconfigured}</option>}
              {settings.providers.map((candidate) => (
                <option key={candidate.id} value={candidate.id}>
                  {candidate.name || t.unnamed}
                </option>
              ))}
            </select>
            <IconChevronDown className="select-field__arrow" />
          </span>
          <div className="settings-model-control">
            <ModelCombobox
              value={binding?.model ?? ""}
              options={models}
              placeholder={t.modelNamePlaceholder}
              disabled={!provider || !binding}
              onChange={(model) => binding && handleRoleModelChange(role, binding, model)}
            />
            <ModelActionButtons
              status={roleStatus[role]}
              disabled={!provider || !binding}
              onGetModels={() => provider && void runRoleModelLoad(role, provider, true)}
              onTestConnection={() =>
                provider && binding && void runRoleTest(role, provider, binding.model)
              }
            />
          </div>
        </div>
        <div className="role__status">
          <ModelStatusBanner status={roleStatus[role]} />
        </div>
      </div>
    );
  };

  /** 关闭并销毁设置窗口，未保存的更改自动丢弃。 */
  const close = () => {
    void api.closeSettings();
  };

  const copyPath = async () => {
    await navigator.clipboard.writeText(filePath);
    setCopiedPath(true);
    setTimeout(() => setCopiedPath(false), 1500);
  };

  const navLabels: Record<SettingsTab, { label: string; desc: string }> = {
    models: { label: t.navModels, desc: t.navModelsDesc },
    capture: { label: t.navCapture, desc: t.navCaptureDesc },
    prompts: { label: t.navPrompts, desc: t.navPromptsDesc },
    speech: { label: t.navSpeech, desc: t.navSpeechDesc },
    general: { label: t.navGeneral, desc: t.navGeneralDesc },
    about: { label: t.navAbout, desc: t.navAboutDesc },
  };
  const isDirty = savedSnapshot !== null && JSON.stringify(settings) !== savedSnapshot;
  const currentNav = navLabels[activeTab];

  // ⌘S 快捷保存；Esc 关闭设置窗口（录制快捷键或展开模型下拉框时优先消费 Esc）
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void save();
        return;
      }
      if (
        e.key === "Escape" &&
        !e.defaultPrevented &&
        !e.isComposing &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey
      ) {
        e.preventDefault();
        void api.closeSettings();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="settings">
      <div className="settings-shell">
        <aside className="settings-nav" aria-label={t.settingsNavAria}>
          <h1 className="settings-nav__title">{t.settingsTitle}</h1>
          <nav className="settings-nav__list">
            {NAV_ITEM_DEFS.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`settings-nav__item${activeTab === item.id ? " is-active" : ""}`}
                  aria-current={activeTab === item.id ? "page" : undefined}
                  onClick={() => setActiveTab(item.id)}
                >
                  <Icon className="settings-nav__icon" />
                  <span>{navLabels[item.id].label}</span>
                </button>
              );
            })}
          </nav>
        </aside>

        <div className="settings-pane">
          <div className="settings__body">
            <div className="settings__inner">
              <header className="settings__head">
                <h2>{currentNav.label}</h2>
                {currentNav.desc && <p className="muted">{currentNav.desc}</p>}
              </header>

              {activeTab === "models" && (
                <>
                  <section className="settings-card">
                    <h2>{t.providersHeading}</h2>
                    <p className="muted">{t.providersDesc}</p>

                    {settings.providers.map((provider) => (
                      <ProviderEditor
                        key={provider.id}
                        provider={provider}
                        models={modelsForProvider(provider)}
                        onChange={updateProvider}
                        onRemove={() => removeProvider(provider.id)}
                        onLoadModels={loadModels}
                      />
                    ))}

                    <button type="button" className="add-provider" onClick={addProvider}>
                      {t.addProvider}
                    </button>
                  </section>

                  <section className="settings-card">
                    <h2>{t.rolesHeading}</h2>
                    <p className="muted">{t.rolesDesc}</p>
                    {roleRow("fast", t.roleFast, t.roleFastHint, settings.fast)}
                    {roleRow("chat", t.roleChat, t.roleChatHint, settings.chat)}
                  </section>
                </>
              )}

              {activeTab === "capture" && (
                <CaptureSection
                  shortcutEnabled={settings.shortcutEnabled}
                  captureShortcut={settings.captureShortcut}
                  toggleShortcutEnabled={settings.toggleShortcutEnabled}
                  toggleShortcut={settings.toggleShortcut}
                  savedShortcutEnabled={savedShortcut?.enabled ?? null}
                  savedCaptureShortcut={savedShortcut?.shortcut ?? null}
                  savedToggleShortcutEnabled={savedShortcut?.toggleEnabled ?? null}
                  savedToggleShortcut={savedShortcut?.toggleShortcut ?? null}
                  port={settings.port}
                  savedPort={savedPort}
                  savedTick={saved ? String(saved.at) : null}
                  onPatch={patch}
                />
              )}

              {activeTab === "prompts" && (
                <PromptSection settings={settings} onPatch={patch} />
              )}

              {activeTab === "speech" && (
                <>
                  <SpeechSection settings={settings} onPatch={patch} />
                  <EudicSection
                    eudic={settings.eudic}
                    savedEudic={savedEudic}
                    onPatch={patch}
                  />
                </>
              )}

              {activeTab === "general" && (
                <>
                  <section className="settings-card">
                    <h2>{t.langAndInteractionHeading}</h2>

                    <label className="inline">
                      {t.uiLanguageLabel}
                      <span className="select-field">
                        <select
                          value={settings.uiLanguage ?? "system"}
                          onChange={(e) =>
                            patch({ uiLanguage: e.target.value as UiLanguage })
                          }
                        >
                          <option value="system">{t.uiLanguageSystem}</option>
                          <option value="en">{t.uiLanguageEn}</option>
                          <option value="zh">{t.uiLanguageZh}</option>
                        </select>
                        <IconChevronDown className="select-field__arrow" />
                      </span>
                    </label>
                    <p className="muted">{t.uiLanguageHint}</p>

                    <label className="inline">
                      {t.explainLanguageLabel}
                      <span className="select-field">
                        <select
                          value={settings.nativeLanguage || "中文"}
                          onChange={(e) => patch({ nativeLanguage: e.target.value })}
                        >
                          <option value="中文">{t.explainLanguageZh}</option>
                          <option value="英文">{t.explainLanguageEn}</option>
                          {settings.nativeLanguage &&
                            settings.nativeLanguage !== "中文" &&
                            settings.nativeLanguage !== "英文" && (
                              <option value={settings.nativeLanguage}>
                                {settings.nativeLanguage}
                              </option>
                            )}
                        </select>
                        <IconChevronDown className="select-field__arrow" />
                      </span>
                    </label>
                    <p className="muted">{t.explainLanguageHint}</p>

                    <label className="inline">
                      {t.chainLookupLabel}
                      <span className="select-field">
                        <select
                          value={settings.chainLookupMode}
                          onChange={(e) =>
                            patch({
                              chainLookupMode: e.target.value as ChainLookupMode,
                            })
                          }
                        >
                          <option value="followUp">{t.chainLookupFollowUp}</option>
                          <option value="newLookup">{t.chainLookupNew}</option>
                        </select>
                        <IconChevronDown className="select-field__arrow" />
                      </span>
                    </label>
                    <p className="muted">{t.chainLookupHint}</p>
                  </section>

                  <SyncSection
                    sync={settings.sync ?? { workerUrl: "", token: "" }}
                    savedSync={savedSync}
                    onPatch={patch}
                  />

                  <BackupSection onRestored={load} />

                  <section className="settings-card">
                    <h2>{t.storageHeading}</h2>
                    <label className="inline inline--wide">
                      {t.configFileLabel}
                      <span className="path-field">
                        <input value={filePath} readOnly spellCheck={false} />
                        <button
                          type="button"
                          title={t.copyPath}
                          onClick={() => void copyPath()}
                          disabled={!filePath}
                        >
                          <IconCopy />
                          {copiedPath ? t.copied : t.copy}
                        </button>
                      </span>
                    </label>
                  </section>
                </>
              )}

              {activeTab === "about" && (
                <AboutSection
                  autoCheckUpdate={settings.autoCheckUpdate ?? true}
                  onPatch={patch}
                />
              )}
            </div>
          </div>

          <footer className="settings__footer">
            {saved ? (
              <span className={saved.kind === "fail" ? "status status--fail" : "status status--ok"}>
                {saved.kind === "ok" ? t.saved : t.saveFailed(saved.error)}
              </span>
            ) : isDirty ? (
              <span className="settings-dirty-hint">{t.unsavedHint}</span>
            ) : (
              <span className="muted" />
            )}
            <button type="button" onClick={close}>
              {t.close}
            </button>
            <button type="button" className="primary" onClick={() => void save()}>
              {t.save}
            </button>
          </footer>
        </div>
      </div>
    </div>
  );
}
