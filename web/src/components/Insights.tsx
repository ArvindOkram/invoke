import { useState } from 'react';
import { Icon, toast } from './ui';

/** The JSON an "insights" code block holds (see the insight-report skill). */
interface Report {
  title?: string; summary?: string; period?: string; sources?: string[];
  takeaways?: string[];
  metrics?: { label: string; value: string; change?: string; trend?: 'up' | 'down' | 'flat' }[];
  insights?: { headline: string; detail?: string; evidence?: string; impact?: 'high' | 'medium' | 'low'; action?: string }[];
  caveats?: string[];
}

// Model output may not match the shape above, so every field is coerced before rendering.
const text = (v: unknown): string | undefined =>
  v == null || v === '' ? undefined : typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : JSON.stringify(v);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v == null || v === '' ? [] : [v]);
const texts = (v: unknown) => list(v).map(text).filter((x): x is string => !!x);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : { headline: v, label: v });
const oneOf = <T extends string>(v: unknown, ok: readonly T[]): T | undefined => (ok.includes(v as T) ? v as T : undefined);

function normalize(data: unknown): Report | undefined {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return undefined;
  const d = data as Record<string, unknown>;
  return {
    title: text(d.title), summary: text(d.summary), period: text(d.period), sources: texts(d.sources),
    takeaways: texts(d.takeaways), caveats: texts(d.caveats),
    metrics: list(d.metrics).map(obj).map(m => ({ label: text(m.label) ?? '', value: text(m.value) ?? '', change: text(m.change), trend: oneOf(m.trend, ['up', 'down', 'flat'] as const) })).filter(m => m.label || m.value),
    insights: list(d.insights).map(obj).map(i => ({ headline: text(i.headline) ?? '', detail: text(i.detail), evidence: text(i.evidence), impact: oneOf(i.impact, ['high', 'medium', 'low'] as const), action: text(i.action) })).filter(i => i.headline),
  };
}

const asText = (r: Report) => [
  `# ${r.title ?? 'Insights'}`, r.summary ?? '',
  r.takeaways?.length ? `## Take-aways\n${r.takeaways.map(t => `- ${t}`).join('\n')}` : '',
  r.metrics?.length ? `## Key numbers\n${r.metrics.map(m => `- ${m.label}: ${m.value}${m.change ? ` (${m.change})` : ''}`).join('\n')}` : '',
  r.insights?.length ? `## Insights\n${r.insights.map(i => `### ${i.headline}\n${i.detail ?? ''}${i.action ? `\n\nNext step: ${i.action}` : ''}`).join('\n\n')}` : '',
  r.caveats?.length ? `## Caveats\n${r.caveats.map(c => `- ${c}`).join('\n')}` : '',
].filter(Boolean).join('\n\n');

/** Renders an "insights" block as a report; while it is still streaming (incomplete JSON) shows a placeholder. */
export function InsightBlock({ raw, streaming }: { raw: string; streaming: boolean }) {
  const [showRaw, setShowRaw] = useState(false);
  let r: Report | undefined;
  try { r = normalize(JSON.parse(raw)); } catch { /* still streaming, or not valid JSON */ }
  if (!r || showRaw) {
    return (
      <div className="insights insights-pending">
        {!r && (streaming
          ? <div className="insights-building"><span className="spinner sm" />Building insights…</div>
          : <div className="insights-building"><Icon name="alert" size={13} />These insights could not be read.</div>)}
        {(showRaw || !r) && <details><summary className="muted small">Raw output</summary><pre>{raw}</pre></details>}
        {r && <button className="link-btn" onClick={() => setShowRaw(false)}>Show report</button>}
      </div>
    );
  }
  const trendIcon = (t?: string) => (t === 'up' ? '▲' : t === 'down' ? '▼' : '■');
  return (
    <div className="insights">
      <div className="insights-head">
        <span className="insights-ic"><Icon name="sparkles" size={16} /></span>
        <div className="insights-title">
          <b>{r.title ?? 'Insights'}</b>
          <span className="muted small">{[r.period, ...(r.sources ?? [])].filter(Boolean).join(' · ')}</span>
        </div>
        <button className="small-btn" onClick={() => { void navigator.clipboard.writeText(asText(r!)).then(() => toast('Insights copied')); }}><Icon name="copy" size={12} />Copy</button>
      </div>
      {r.summary && <p className="insights-summary">{r.summary}</p>}

      {!!r.metrics?.length && (
        <div className="insights-metrics">
          {r.metrics.slice(0, 4).map((m, n) => (
            <div key={n} className="metric">
              <span className="metric-label">{m.label}</span>
              <span className="metric-value">{m.value}</span>
              {m.change && <span className={`metric-change trend-${m.trend ?? 'flat'}`}>{trendIcon(m.trend)} {m.change}</span>}
            </div>
          ))}
        </div>
      )}

      {!!r.takeaways?.length && (
        <div className="takeaways">
          <div className="field-label">Take-aways</div>
          <ol>{r.takeaways.map((t, i) => <li key={i}>{t}</li>)}</ol>
        </div>
      )}

      {!!r.insights?.length && (
        <div className="insight-list">
          {r.insights.map((i, n) => (
            <div key={n} className="insight">
              <div className="insight-top">
                <span className={`impact impact-${i.impact ?? 'medium'}`}>{i.impact ?? 'medium'} impact</span>
                <b>{i.headline}</b>
              </div>
              {i.detail && <p>{i.detail}</p>}
              {i.action && <p className="insight-action"><Icon name="arrowDown" size={12} />{i.action}</p>}
              {i.evidence && <details className="insight-evidence"><summary>How we know</summary><p>{i.evidence}</p></details>}
            </div>
          ))}
        </div>
      )}

      {!!r.caveats?.length && (
        <div className="caveats"><Icon name="alert" size={13} /><ul>{r.caveats.map((c, i) => <li key={i}>{c}</li>)}</ul></div>
      )}
      <button className="link-btn insights-rawbtn" onClick={() => setShowRaw(true)}>Raw output</button>
    </div>
  );
}
