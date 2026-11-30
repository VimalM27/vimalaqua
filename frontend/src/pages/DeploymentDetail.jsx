import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ExternalLink, Play, Square, RotateCw, Rocket, Trash2, RefreshCw } from 'lucide-react';
import { useToast } from '../context/ToastContext.jsx';
import { useAsync, useAction } from '../hooks/useAsync.js';
import { get, post, put, del, upload } from '../services/api.js';
import { PageHeader, Card, Table, Tabs, Confirm, StatusBadge, Loading, ErrorState, EmptyState, Field, Stat } from '../components/ui.jsx';
import { bytes, pct, when, ago } from '../services/format.js';

const PIPE = ['pending', 'building', 'deploying', 'running'];

export default function DeploymentDetail() {
  const { id } = useParams(); const toast = useToast(); const nav = useNavigate();
  const d = useAsync(() => get(`/deployments/${id}`), [id], { pollMs: 3000 });
  const [tab, setTab] = useState('overview'); const [busy, run] = useAction(toast); const [confirm, setConfirm] = useState(null);
  const file = useRef(); const admin = d.data && ['owner', 'project_admin'].includes(d.data.role);
  const dep = d.data;

  const act = (a, msg) => run(async () => { await post(`/deployments/${id}/${a}`); d.refresh(); }, msg);
  const redeploy = (f) => run(async () => { const form = new FormData(); if (f) form.append('source', f); await upload(`/deployments/${id}/redeploy`, form); d.refresh(); }, 'Redeploy queued');
  const inProgress = dep && ['pending', 'building', 'deploying'].includes(dep.status);

  if (d.loading && !dep) return <Loading />;
  if (d.error && !dep) return <ErrorState error={d.error} retry={d.reload} />;
  return (
    <>
      <div className="mb-3 text-sm text-ink-300"><Link to="/app/deployments" className="hover:text-ink-100">Deployments</Link> / {dep.name}</div>
      <PageHeader title={<span className="flex items-center gap-3">{dep.name} <StatusBadge status={dep.status} /></span>}
        description={dep.status === 'running' ? <a className="inline-flex items-center gap-1 text-signal-400 hover:underline" href={dep.public_url} target="_blank" rel="noreferrer">{dep.public_url} <ExternalLink size={13} /></a> : `Public URL (once running): ${dep.public_url}`}
        actions={admin && <>
          {dep.status === 'running' && <button className="btn-secondary" disabled={busy} onClick={() => act('restart', 'Restart queued')}><RotateCw size={15} /> Restart</button>}
          {dep.status === 'running' && <button className="btn-secondary" disabled={busy} onClick={() => act('stop', 'Stop queued')}><Square size={15} /> Stop</button>}
          {dep.status === 'stopped' && <button className="btn-secondary" disabled={busy} onClick={() => act('start', 'Start queued')}><Play size={15} /> Start</button>}
          <input ref={file} type="file" accept=".zip" className="hidden" onChange={(e) => { if (e.target.files[0]) redeploy(e.target.files[0]); e.target.value = ''; }} />
          {dep.source_type === 'upload' && <button className="btn-secondary" disabled={busy || inProgress} onClick={() => file.current.click()}>Upload new version</button>}
          <button className="btn-primary" disabled={busy || inProgress} onClick={() => redeploy()}><Rocket size={15} /> Redeploy</button>
          <button className="btn-danger" onClick={() => setConfirm('delete')}><Trash2 size={15} /></button>
        </>} />
      {dep.status_message && <div className="mb-5 rounded-md border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-sm text-amber-200">{dep.status_message}</div>}
      <Pipeline status={dep.status} failed={dep.status === 'failed'} />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'overview', label: 'Overview' }, { id: 'logs', label: 'Logs' }, { id: 'history', label: 'History' }, { id: 'config', label: 'Configuration' }]} />
      {tab === 'overview' && (
        <>
          <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Stat label="CPU" value={dep.status === 'running' && dep.last_stats ? pct(dep.last_stats.cpuPercent) : '-'} hint={`limit ${dep.cpu_limit} core`} />
            <Stat label="Memory" value={dep.status === 'running' && dep.last_stats ? bytes(dep.last_stats.memUsageBytes) : '-'} hint={`limit ${dep.memory_limit_mb} MB`} />
            <Stat label="Health" value={dep.last_health ? (dep.last_health.ok ? 'Healthy' : 'Unhealthy') : '-'} hint={dep.last_health ? `checked ${ago(dep.last_health.at)}` : 'not checked yet'} tone={dep.last_health && !dep.last_health.ok ? 'bad' : undefined} />
            <Stat label="Deployments" value={dep.deploy_count} hint={`runtime ${dep.runtime}`} />
          </div>
          <Card title="Details"><dl className="grid gap-4 text-sm sm:grid-cols-2">
            {[['Source', dep.source_type === 'github' ? dep.source_ref : 'Uploaded archive'], ['Internal port', dep.internal_port], ['Image', dep.current_image || '-'], ['Created', when(dep.created_at)], ['Environment variables', dep.envKeys.length ? dep.envKeys.join(', ') : 'none'], ['Database attached', dep.database_id ? 'yes (DATABASE_URL injected)' : 'no']].map(([k, v]) => <div key={k}><dt className="text-ink-400">{k}</dt><dd className="mt-0.5 break-all text-ink-100">{v}</dd></div>)}
          </dl></Card>
        </>
      )}
      {tab === 'logs' && <Logs id={id} runs={dep.runs} active={inProgress || dep.status === 'running'} toast={toast} />}
      {tab === 'history' && <Card pad={false}><Table rows={dep.runs} empty={<EmptyState title="No deployments yet" />} columns={[{ label: 'Version', render: (r) => `v${r.version}` }, { label: 'Trigger', key: 'trigger' }, { label: 'Result', render: (r) => <StatusBadge status={r.status} /> }, { label: 'Started', render: (r) => when(r.started_at) }, { label: 'Finished', render: (r) => (r.finished_at ? when(r.finished_at) : '-') }, { label: 'Error', render: (r) => <span className="text-xs text-red-300">{r.error || ''}</span> }]} /></Card>}
      {tab === 'config' && admin && <Config dep={dep} onSaved={d.refresh} toast={toast} />}
      {tab === 'config' && !admin && <Card><p className="text-sm text-ink-300">Only project administrators can change configuration.</p></Card>}
      {confirm === 'delete' && <Confirm danger title={`Delete ${dep.name}?`} message="The container, image and stored source are removed. The public URL stops working." confirmLabel="Delete deployment" busy={busy} onClose={() => setConfirm(null)} onConfirm={async () => { const ok = await run(() => del(`/deployments/${id}`), 'Deletion queued'); if (ok) nav('/app/deployments'); }} />}
    </>
  );
}

function Pipeline({ status, failed }) {
  const idx = PIPE.indexOf(status);
  const steps = [['pending', 'Queued'], ['building', 'Validate & build'], ['deploying', 'Start & health check'], ['running', 'Live']];
  return (
    <ol className="mb-6 grid grid-cols-4 gap-2" aria-label="Deployment pipeline">
      {steps.map(([k, label], i) => {
        const done = status === 'running' || (idx > i && !failed); const current = idx === i && !failed && status !== 'running';
        return <li key={k} className={`rounded-md border px-3 py-2 text-xs ${failed && i === Math.max(1, idx) ? 'border-red-500/50 text-red-300' : done ? 'border-tide-500/40 text-tide-300' : current ? 'border-signal-500 text-signal-400' : 'border-abyss-600 text-ink-400'}`}>{label}</li>;
      })}
    </ol>
  );
}

function Logs({ id, runs, active, toast }) {
  const [stream, setStream] = useState(''); const [lines, setLines] = useState([]); const last = useRef(0); const box = useRef(); const key = useRef(stream);
  useEffect(() => { key.current = stream; last.current = 0; setLines([]); }, [stream, id]);
  const poll = useAsync(async () => {
    const r = await get(`/deployments/${id}/logs?after=${last.current}${stream ? `&stream=${stream}` : ''}`);
    if (r.logs.length) { last.current = r.lastId; setLines((l) => [...l, ...r.logs].slice(-3000)); }
    return true;
  }, [id, stream], { pollMs: active ? 2000 : 0 });
  useEffect(() => { if (box.current) box.current.scrollTop = box.current.scrollHeight; }, [lines]);
  const COLORS = { error: 'text-red-300', warn: 'text-amber-300', info: 'text-ink-200' };
  return (
    <Card title="Logs" actions={<>
      <select aria-label="Log stream" className="input h-8 w-auto py-0" value={stream} onChange={(e) => setStream(e.target.value)}><option value="">All</option><option value="build">Build</option><option value="deploy">Deploy</option><option value="runtime">Runtime</option><option value="system">System</option></select>
      <button className="btn-secondary h-8" onClick={async () => { try { await post(`/deployments/${id}/runtime-logs/sync`); toast.success('Fetching runtime logs...'); setTimeout(() => poll.refresh(), 2500); } catch (e) { toast.error(e); } }}><RefreshCw size={14} /> Fetch runtime logs</button>
    </>} pad={false}>
      <div ref={box} className="h-96 overflow-auto bg-abyss-950 p-4 font-mono text-xs leading-relaxed" role="log">
        {lines.length === 0 ? <span className="text-ink-400">No log lines yet.</span> : lines.map((l) => <div key={l.id} className={COLORS[l.level] || COLORS.info}><span className="mr-3 text-ink-400">{new Date(l.created_at).toLocaleTimeString()}</span><span className="mr-2 text-tide-500">[{l.stream}]</span>{l.message}</div>)}
      </div>
    </Card>
  );
}

function Config({ dep, onSaved, toast }) {
  const [text, setText] = useState(''); const [busy, run] = useAction(toast);
  const save = async (e) => {
    e.preventDefault();
    let env;
    try { env = Object.fromEntries(text.trim().split('\n').filter(Boolean).map((l) => { const i = l.indexOf('='); if (i < 1) throw new Error(`Invalid line: ${l}`); return [l.slice(0, i).trim(), l.slice(i + 1)]; })); } catch (x) { toast.error(x.message); return; }
    const ok = await run(() => put(`/deployments/${dep.id}/env`, { env }), 'Saved. Redeploy to apply.');
    if (ok) { setText(''); onSaved(); }
  };
  return (
    <Card title="Environment variables">
      <p className="mb-4 text-sm text-ink-300">Current names: {dep.envKeys.length ? dep.envKeys.join(', ') : 'none'}. Values are encrypted and cannot be displayed. Saving replaces the full set; redeploy afterwards.</p>
      <form onSubmit={save}><Field label="New set (KEY=value per line)"><textarea className="input mt-1.5 h-32 font-mono" value={text} onChange={(e) => setText(e.target.value)} /></Field><button className="btn-primary" disabled={busy}>Save variables</button></form>
    </Card>
  );
}
