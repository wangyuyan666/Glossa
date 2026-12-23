import { useEffect, useState } from "react";

import * as api from "../lib/api";
import { useI18n } from "../lib/i18n";
import type {
  PromptTemplate,
  Settings as SettingsData,
  TemplateKind,
} from "../lib/types";
import { IconChevronDown } from "../ui/icons";
import { TemplateEditor } from "./TemplateEditor";

interface Props {
  settings: SettingsData;
  onPatch: (fields: Partial<SettingsData>) => void;
}

const KINDS: TemplateKind[] = ["explain", "chat"];
const LEGACY_KINDS: TemplateKind[] = ["word", "sentence", "translate"];

/** 新旧选择记录都保留；真实请求只读取 explain / chat。 */
const ACTIVE_FIELDS: Record<TemplateKind, keyof SettingsData> = {
  explain: "activeExplain",
  chat: "activeChat",
  word: "activeWord",
  sentence: "activeSentence",
  translate: "activeTranslate",
};

function activeField(kind: TemplateKind): keyof SettingsData {
  return ACTIVE_FIELDS[kind];
}

export function PromptSection({ settings, onPatch }: Props) {
  const { t } = useI18n();
  const [builtins, setBuiltins] = useState<PromptTemplate[]>([]);
  const [variables, setVariables] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);

  useEffect(() => {
    void api.builtinTemplates().then(setBuiltins);
    void api.templateVariables().then(setVariables);
  }, []);

  const all = [...builtins, ...settings.templates];
  const legacyTemplates = settings.templates.filter((template) =>
    LEGACY_KINDS.includes(template.kind),
  );
  const editing = settings.templates.find((t) => t.id === editingId) ?? null;

  const setActive = (kind: TemplateKind, id: string | null) => {
    onPatch({ [activeField(kind)]: id } as Partial<SettingsData>);
  };

  const displayName = (template: PromptTemplate) =>
    template.builtin ? t.builtinTemplateName(template.kind) : template.name || t.unnamed;

  /** 从内置模板复制一份可编辑的。没人愿意从空白开始写提示词。 */
  const copyFrom = (source: PromptTemplate) => {
    const copy: PromptTemplate = {
      id: crypto.randomUUID(),
      name: t.copyName(displayName(source)),
      kind: source.kind,
      body: source.body,
      builtin: false,
    };
    onPatch({ templates: [...settings.templates, copy] });
    setEditingId(copy.id);
  };

  const updateTemplate = (next: PromptTemplate) => {
    onPatch({
      templates: settings.templates.map((t) => (t.id === next.id ? next : t)),
    });
  };

  const removeTemplate = (template: PromptTemplate) => {
    // 正被选用的模板删掉后，选用状态一并清空，否则会留下指向空气的 id。
    const patch: Partial<SettingsData> = {
      templates: settings.templates.filter((t) => t.id !== template.id),
    };
    if (settings[activeField(template.kind)] === template.id) {
      Object.assign(patch, { [activeField(template.kind)]: null });
    }
    onPatch(patch);
    if (editingId === template.id) setEditingId(null);
  };

  return (
    <section className="settings-card">
      <h2>{t.promptsHeading}</h2>
      <p className="muted">{t.promptsDesc}</p>
      {legacyTemplates.length > 0 && (
        <p className="warn">{t.legacyTemplatesWarn}</p>
      )}

      {KINDS.map((kind) => {
        const active = settings[activeField(kind)] as string | null;
        const options = all.filter((tpl) => tpl.kind === kind);
        return (
          <label key={kind} className="inline">
            {t.templateKindLabel(kind)}
            <span className="select-field">
              <select
                value={active ?? ""}
                onChange={(e) => setActive(kind, e.target.value || null)}
              >
                <option value="">{t.builtinOption}</option>
                {options
                  .filter((tpl) => !tpl.builtin)
                  .map((tpl) => (
                    <option key={tpl.id} value={tpl.id}>
                      {tpl.name || t.unnamed}
                    </option>
                  ))}
              </select>
              <IconChevronDown className="select-field__arrow" />
            </span>
          </label>
        );
      })}

      <h3 className="prompts__subhead">{t.manageTemplates}</h3>
      <ul className="templates">
        {all.map((template) => (
          <li key={template.id} className="template">
            <span className="template__name">
              {template.builtin && <span title={t.builtinReadonlyTitle}>🔒 </span>}
              {displayName(template)}
            </span>
            <span className="template__kind">{t.templateKindLabel(template.kind)}</span>
            {template.builtin ? (
              <button type="button" onClick={() => copyFrom(template)}>
                {t.copyAsMine}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() =>
                    setEditingId(editingId === template.id ? null : template.id)
                  }
                >
                  {editingId === template.id ? t.collapse : t.edit}
                </button>
                <button
                  type="button"
                  className="danger"
                  onClick={() => removeTemplate(template)}
                >
                  {t.remove}
                </button>
              </>
            )}
          </li>
        ))}
      </ul>

      {editing && (
        <TemplateEditor
          template={editing}
          variables={variables}
          onChange={updateTemplate}
          onClose={() => setEditingId(null)}
        />
      )}
    </section>
  );
}
