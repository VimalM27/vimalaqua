import { useEffect, useState } from 'react';
import { Loader2, X, Copy, Check, AlertTriangle, Inbox } from 'lucide-react';

export function Spinner({ size = 18 }) { return <Loader2 size={size} className="animate-spin text-tide-400" aria-label="Loading" />; }

export function PageHeader({ title, description, actions }) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-xl font-semibold text-ink-100">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-sm text-ink-300">{description}</p>}
      </div>
      <div className="flex flex-wrap gap-2">{actions}</div>
    </div>
  );
}

const TONES = {
  running: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30', ready: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30', active: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30', verified: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30', up: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30', enforced: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30', enabled: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30',
  pending: 'bg-amber-500/10 text-amber-300 border-amber-500/30', building: 'bg-signal-500/10 text-signal-400 border-signal-500/30', deploying: 'bg-signal-500/10 text-signal-400 border-signal-500/30', creating: 'bg-signal-500/10 text-signal-400 border-signal-500/30', deleting: 'bg-amber-500/10 text-amber-300 border-amber-500/30',
  failed: 'bg-red-500/10 text-red-300 border-red-500/30', down: 'bg-red-500/10 text-red-300 border-red-500/30', suspended: 'bg-red-500/10 text-red-300 border-red-500/30', not_enforced: 'bg-amber-500/10 text-amber-300 border-amber-500/30',
  stopped: 'bg-slate-500/10 text-slate-300 border-slate-500/30', not_configured: 'bg-slate-500/10 text-slate-300 border-slate-500/30',
};
export function StatusBadge({ status }) {
  const live = ['building', 'deploying', 'creating', 'pending'].includes(status);
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${TONES[status] || TONES.stopped}`}>
      <span className={`h-1.5 w-1.5 rounded-full bg-current ${live ? 'animate-pulse' : ''}`} />
      {String(status).replace('_', ' ')}
    </span>
  );
}

export function Card({ title, actions, children, className = '', pad = true }) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && (
        <header className="flex items-center justify-between gap-3 border-b border-abyss-600/70 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-ink-100">{title}</h2>
          <div className="flex gap-2">{actions}</div>
        </header>
      )}
      <div className={pad ? 'p-5' : ''}>{children}</div>
    </section>
  );
}

export function Stat({ label, value, hint, tone }) {
  return (
    <div className="card p-4">
      <div className="text-xs text-ink-300">{label}</div>
      <div className={`mt-1.5 text-2xl font-semibold tabular-nums ${tone === 'bad' ? 'text-red-300' : 'text-ink-100'}`}>{value}</div>
      {hint && <div className="mt-1 text-xs text-ink-400">{hint}</div>}
    </div>
  );
}

export function UsageBar({ label, used, max, format = (n) => n }) {
  const p = max > 0 ? Math.min(100, (used / max) * 100) : 0;
  return (
    <div>
      <div className="mb-1.5 flex justify-between text-xs"><span className="text-ink-300">{label}</span><span className="tabular-nums text-ink-200">{format(used)} / {format(max)}</span></div>
      <div className="h-2 overflow-hidden rounded-full bg-abyss-900" role="progressbar" aria-valuenow={Math.round(p)} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
        <div className={`h-full rounded-full ${p > 90 ? 'bg-red-400' : p > 70 ? 'bg-amber-400' : 'bg-tide-400'}`} style={{ width: `${p}%` }} />
      </div>
    </div>
  );
}

export function EmptyState({ title, text, action }) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
      <Inbox size={30} className="text-ink-400" />
      <div className="text-sm font-medium text-ink-100">{title}</div>
      {text && <p className="max-w-sm text-sm text-ink-300">{text}</p>}
      {action}
    </div>
  );
}

export function ErrorState({ error, retry }) {
  return (
    <div className="card flex items-start gap-3 border-red-500/30 p-4 text-sm">
      <AlertTriangle size={18} className="mt-0.5 shrink-0 text-red-400" />
      <div className="flex-1"><div className="font-medium text-red-200">Could not load this page</div><div className="mt-0.5 text-ink-300">{error.message}</div></div>
      {retry && <button className="btn-secondary" onClick={retry}>Try again</button>}
    </div>
  );
}

export function Loading({ label = 'Loading' }) { return <div className="flex items-center gap-3 p-8 text-sm text-ink-300"><Spinner /> {label}...</div>; }

export function Modal({ title, onClose, children, footer, wide }) {
  useEffect(() => { const h = (e) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h); }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-abyss-950/80 p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title} className={`card max-h-[90vh] w-full overflow-auto shadow-2xl ${wide ? 'max-w-2xl' : 'max-w-md'}`}>
        <header className="flex items-center justify-between border-b border-abyss-600/70 px-5 py-3.5">
          <h2 className="font-semibold">{title}</h2>
          <button onClick={onClose} aria-label="Close" className="text-ink-400 hover:text-ink-100"><X size={18} /></button>
        </header>
        <div className="p-5">{children}</div>
        {footer && <footer className="flex justify-end gap-2 border-t border-abyss-600/70 px-5 py-3.5">{footer}</footer>}
      </div>
    </div>
  );
}

export function Confirm({ title, message, confirmLabel = 'Confirm', danger, onConfirm, onClose, busy }) {
  return (
    <Modal title={title} onClose={onClose} footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className={danger ? 'btn-danger' : 'btn-primary'} disabled={busy} onClick={onConfirm}>{busy && <Spinner size={14} />}{confirmLabel}</button></>}>
      <p className="text-sm text-ink-200">{message}</p>
    </Modal>
  );
}

export function Field({ label, hint, children }) {
  return <div className="mb-4"><label className="label">{label}{children}</label>{hint && <p className="-mt-1 text-xs text-ink-400">{hint}</p>}</div>;
}

export function CopyBox({ value, secret }) {
  const [done, setDone] = useState(false);
  const [show, setShow] = useState(!secret);
  return (
    <div className="flex items-center gap-2 rounded-md border border-abyss-500 bg-abyss-900 px-3 py-2">
      <code className="min-w-0 flex-1 truncate font-mono text-xs text-tide-300">{show ? value : '•'.repeat(24)}</code>
      {secret && <button className="text-xs text-ink-300 hover:text-ink-100" onClick={() => setShow(!show)}>{show ? 'Hide' : 'Show'}</button>}
      <button aria-label="Copy" className="text-ink-300 hover:text-ink-100" onClick={() => { navigator.clipboard.writeText(value); setDone(true); setTimeout(() => setDone(false), 1500); }}>{done ? <Check size={15} className="text-tide-400" /> : <Copy size={15} />}</button>
    </div>
  );
}

export function Table({ columns, rows, empty, rowKey = (r) => r.id, onRow }) {
  if (!rows.length) return empty || <EmptyState title="Nothing here yet" />;
  return (
    <div className="overflow-x-auto">
      <table className="w-full">
        <thead className="border-b border-abyss-600/70"><tr>{columns.map((c) => <th key={c.key || c.label} className="th">{c.label}</th>)}</tr></thead>
        <tbody className="divide-y divide-abyss-600/50">
          {rows.map((r) => (
            <tr key={rowKey(r)} className={onRow ? 'cursor-pointer hover:bg-abyss-700/50' : ''} onClick={onRow ? () => onRow(r) : undefined}>
              {columns.map((c) => <td key={c.key || c.label} className={`td ${c.className || ''}`}>{c.render ? c.render(r) : r[c.key]}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Tabs({ tabs, value, onChange }) {
  return (
    <div className="mb-5 flex gap-1 border-b border-abyss-600/70" role="tablist">
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={value === t.id} onClick={() => onChange(t.id)} className={`-mb-px border-b-2 px-4 py-2.5 text-sm font-medium ${value === t.id ? 'border-tide-400 text-ink-100' : 'border-transparent text-ink-300 hover:text-ink-100'}`}>{t.label}</button>
      ))}
    </div>
  );
}
