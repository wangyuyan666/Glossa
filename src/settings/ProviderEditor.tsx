import { useEffect, useRef, useState } from "react";

import * as api from "../lib/api";
import { useI18n } from "../lib/i18n";
import type { Protocol, Provider } from "../lib/types";
import {
  DEFAULT_MAX_TOKENS,
  PROTOCOL_DEFAULT_BASE_URL,
} from "../lib/types";
import { IconChevronDown, IconEye, IconEyeOff } from "../ui/icons";
import {
  ModelActionButtons,
  ModelStatusBanner,
  type ModelActionStatus,
  type ModelLoadResult,
} from "./ModelActions";
import { ModelCombobox } from "./ModelCombobox";

interface Props {
  provider: Provider;
  models: string[];
  onChange: (provider: Provider) => void;
  onRemove: () => void;
  onLoadModels: (provider: Provider, force: boolean) => Promise<ModelLoadResult>;
}

export function ProviderEditor({
  provider,
  models,
  onChange,
  onRemove,
  onLoadModels,
}: Props) {
  const { t } = useI18n();
  const [revealKey, setRevealKey] = useState(false);
  const [testModel, setTestModel] = useState("");
  const [status, setStatus] = useState<ModelActionStatus>({ kind: "idle" });
  const operation = useRef(0);

  const patch = (fields: Partial<Provider>) => onChange({ ...provider, ...fields });

  useEffect(() => {
    operation.current += 1;
    setStatus({ kind: "idle" });
  }, [provider.protocol, provider.baseUrl, provider.apiKey, provider.maxTokens]);

  const changeProtocol = (protocol: Protocol) => {
    // base_url 还停在上一个协议的默认值时才跟着换，避免覆盖用户填的自定义地址。
    const isDefault =
      !provider.baseUrl.trim() ||
      Object.values(PROTOCOL_DEFAULT_BASE_URL).includes(provider.baseUrl.trim());
    patch({
      protocol,
      baseUrl: isDefault ? PROTOCOL_DEFAULT_BASE_URL[protocol] : provider.baseUrl,
    });
  };

  const fetchModels = async () => {
    const currentOperation = operation.current + 1;
    operation.current = currentOperation;
    setStatus({ kind: "loading", action: "models" });
    try {
      const { models: loadedModels } = await onLoadModels(provider, true);
      if (operation.current !== currentOperation) return;
      setStatus(
        loadedModels.length
          ? {
              kind: "success",
              action: "models",
              message: t.modelsLoaded(loadedModels.length),
            }
          : {
              kind: "error",
              action: "models",
              message: t.modelsEmpty,
            },
      );
    } catch (e) {
      if (operation.current !== currentOperation) return;
      setStatus({
        kind: "error",
        action: "models",
        message: t.modelsFailed(String(e)),
      });
    }
  };

  const test = async () => {
    const model = testModel.trim();
    if (!model) {
      operation.current += 1;
      setStatus({
        kind: "error",
        action: "test",
        message: t.fillModelFirst,
      });
      return;
    }

    const currentOperation = operation.current + 1;
    operation.current = currentOperation;
    setStatus({ kind: "loading", action: "test" });
    try {
      const reply = await api.testProvider(provider, model);
      if (operation.current !== currentOperation) return;
      setStatus({
        kind: "success",
        action: "test",
        message: t.testSuccess(reply),
      });
    } catch (e) {
      if (operation.current !== currentOperation) return;
      setStatus({
        kind: "error",
        action: "test",
        message: t.testFailed(String(e)),
      });
    }
  };

  const handleTestModelChange = (value: string) => {
    setTestModel(value);
    if (status.kind !== "idle" && status.action === "test") {
      operation.current += 1;
      setStatus({ kind: "idle" });
    }
  };

  const inputId = `test-model-${provider.id}`;

  return (
    <fieldset className="provider">
      <div className="provider__head">
        <input
          className="provider__name"
          value={provider.name}
          placeholder={t.providerNamePlaceholder}
          onChange={(e) => patch({ name: e.target.value })}
        />
        <button type="button" className="danger provider__remove" onClick={onRemove}>
          {t.remove}
        </button>
      </div>

      <label>
        {t.protocol}
        <span className="select-field">
          <select
            value={provider.protocol}
            onChange={(e) => changeProtocol(e.target.value as Protocol)}
          >
            <option value="openai">{t.protocolOpenai}</option>
            <option value="anthropic">{t.protocolAnthropic}</option>
          </select>
          <IconChevronDown className="select-field__arrow" />
        </span>
      </label>

      <label>
        {t.apiEndpoint}
        <input
          value={provider.baseUrl}
          placeholder={PROTOCOL_DEFAULT_BASE_URL[provider.protocol]}
          onChange={(e) => patch({ baseUrl: e.target.value })}
        />
      </label>

      <label>
        {t.apiKey}
        <span className="key-field">
          <input
            type={revealKey ? "text" : "password"}
            value={provider.apiKey}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => patch({ apiKey: e.target.value })}
          />
          <button
            type="button"
            className="key-field__eye"
            title={revealKey ? t.hideSecret : t.showSecret}
            onClick={() => setRevealKey((value) => !value)}
          >
            {revealKey ? <IconEyeOff /> : <IconEye />}
          </button>
        </span>
      </label>

      <label>
        {t.maxTokens}
        <input
          type="number"
          min={256}
          step={1000}
          value={provider.maxTokens ?? ""}
          placeholder={t.maxTokensPlaceholder(DEFAULT_MAX_TOKENS)}
          onChange={(e) => {
            // 清空 → null（回落默认值）。解析不出数字也当没填，别把 NaN 存进配置。
            const value = Number(e.target.value);
            patch({ maxTokens: Number.isFinite(value) && value > 0 ? value : null });
          }}
        />
        <small className="provider__note">{t.maxTokensNote(DEFAULT_MAX_TOKENS)}</small>
      </label>

      <div className="provider__test">
        <label htmlFor={inputId}>{t.testModel}</label>
        <div className="settings-model-control">
          <ModelCombobox
            id={inputId}
            value={testModel}
            options={models}
            placeholder={t.testModelPlaceholder}
            onChange={handleTestModelChange}
          />
          <ModelActionButtons
            status={status}
            onGetModels={() => void fetchModels()}
            onTestConnection={() => void test()}
          />
        </div>
      </div>

      <ModelStatusBanner status={status} />
    </fieldset>
  );
}
