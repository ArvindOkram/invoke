import type { GuardRule } from '../../../shared/types';

const KIND_HELP: Record<GuardRule['kind'], string> = {
  tool: 'Tool name, * allowed (Bash, Write, mcp__slack__*)',
  bash: 'Text in the command, or /regex/',
  path: 'File path glob (**/.env*, src/**)',
};

export function GuardEditor({ value, onChange }: { value: GuardRule[]; onChange: (g: GuardRule[]) => void }) {
  const set = (i: number, patch: Partial<GuardRule>) => onChange(value.map((g, j) => (j === i ? { ...g, ...patch } : g)));
  return (
    <div className="guards">
      {value.length === 0 && <p className="muted small">No rules.</p>}
      {value.map((g, i) => (
        <div className="guard-row" key={g.id || i}>
          <select value={g.action} onChange={e => set(i, { action: e.target.value as GuardRule['action'] })} className={`act act-${g.action}`}>
            <option value="block">Block</option>
            <option value="ask">Ask me</option>
            <option value="allow">Allow</option>
          </select>
          <select value={g.kind} onChange={e => set(i, { kind: e.target.value as GuardRule['kind'] })}>
            <option value="tool">Tool</option>
            <option value="bash">Command</option>
            <option value="path">Path</option>
          </select>
          <input value={g.pattern} placeholder={KIND_HELP[g.kind]} onChange={e => set(i, { pattern: e.target.value })} />
          <input value={g.label ?? ''} placeholder="Label (optional)" onChange={e => set(i, { label: e.target.value })} />
          <button className="icon" title="Remove" onClick={() => onChange(value.filter((_, j) => j !== i))}>✕</button>
        </div>
      ))}
      <button className="small-btn" onClick={() => onChange([...value, { id: '', kind: 'tool', pattern: '', action: 'ask' }])}>+ Add rule</button>
    </div>
  );
}
