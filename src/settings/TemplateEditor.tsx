import { useEffect, useState } from "react";

import * as api from "../lib/api";
import { useI18n } from "../lib/i18n";
import type {
  PromptTemplate,
  TemplateIssue,
  TemplateProbe,
} from "../lib/types";

interface Props {
  template: PromptTemplate;
  variables: string[];
  onChange: (template: PromptTemplate) => void;
  onClose: () => void;
}

/** 编辑一个用户模板：正文、静态检查、实测。 */
export function TemplateEditor({ template, variables, onChange, onClose }: Props) {
  const { t } = useI18n();
  const variableHelp: Record<string, string> = {
    nativeLanguage: t.varNativeLanguage,
    context: t.varContext,
  };
  const [issues, setIssues] = useState<TemplateIssue[]>([]);
  const [probe, setProbe] = useState<TemplateProbe | null>(null);
  const [probing, setProbing] = useState(false);
  const [probeError, setProbeError] = useState<string | null>(null);

  // 静态检查免费且瞬时，边打字边跑，不用等用户点按钮。
  useEffect(() => {
    const timer = setTimeout(() => {
      void api.checkTemplate(template.kind, template.body).then(setIssues);
    }, 300);
    return () => clearTimeout(timer);
  }, [template.kind, template.body]);

  const runProbe = async () => {
    setProbing(true);
    setProbeError(null);
    setProbe(null);
    try {
      setProbe(await api.probeTemplate(template.kind, template.body));
    } catch (e) {
      setProbeError(String(e));
    } finally {
      setProbing(false);
    }
  };

  return (
    <div className="editor">
      <div className="editor__head">
        <input
          className="editor__name"
          value={template.name}
          placeholder={t.templateNamePlaceholder}
          onChange={(e) => onChange({ ...template, name: e.target.value })}
        />
        <span className="editor__kind">{t.templateKindLabel(template.kind)}</span>
        <button type="button" onClick={onClose}>
          {t.collapse}
        </button>
      </div>

      <textarea
        className="editor__body"
        value={template.body}
        rows={16}
        spellCheck={false}
        onChange={(e) => onChange({ ...template, body: e.target.value })}
      />

      <details className="editor__vars">
        <summary>{t.availableVariables}</summary>
        <dl>
          {variables.map((name) => (
            <div key={name}>
              <dt>
                <code>{`{{${name}}}`}</code>
              </dt>
              <dd>{variableHelp[name] ?? ""}</dd>
            </div>
          ))}
        </dl>
        <p className="muted">{t.selectionNotVariable}</p>
      </details>

      {issues.map((issue, i) => (
        <p key={i} className={`status status--${issue.level === "error" ? "fail" : "busy"}`}>
          {issue.level === "error" ? "✗ " : "⚠ "}
          {issue.message}
        </p>
      ))}

      <div className="editor__actions">
        <button type="button" onClick={() => void runProbe()} disabled={probing}>
          {probing ? t.probing : template.kind === "explain" ? t.probeAllThree : t.probeOnce}
        </button>
        <span className="muted">
          {template.kind === "explain" ? t.probeExplainHint : t.probeChatHint}
        </span>
      </div>

      {probeError && <p className="status status--fail">{probeError}</p>}

      {probe && (
        <div className="probe">
          <p className={`status status--${probe.passed ? "ok" : "fail"}`}>
            {probe.passed ? `✓ ${t.probePassed}` : `✗ ${t.probeFailed}`}
          </p>
          {probe.cases.map((result) => (
            <div key={`${result.label}-${result.input}`} className="probe__case">
              <p className={`status status--${result.passed ? "ok" : "fail"}`}>
                {result.passed ? "✓" : "✗"} {result.label}: {result.input}
              </p>
              {!result.parsed && (
                <p className="status status--fail">{t.probeInvalidJson}</p>
              )}
              {result.expectedMode && result.actualMode !== result.expectedMode && (
                <p className="status status--fail">
                  {t.probeModeMismatch(result.expectedMode, result.actualMode ?? "—")}
                </p>
              )}
              {result.missingFields.length > 0 && (
                <p className="status status--fail">
                  {t.probeMissingFields(result.missingFields.join(", "))}
                </p>
              )}
              {result.typeErrors.length > 0 && (
                <p className="status status--fail">
                  {t.probeTypeErrors(result.typeErrors.join("; "))}
                </p>
              )}
              {result.unexpectedFields.length > 0 && (
                <p className="status status--fail">
                  {t.probeUnexpectedFields(result.unexpectedFields.join(", "))}
                </p>
              )}
              <pre className="probe__raw">{result.raw}</pre>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
