import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, ExternalLink } from 'lucide-react';
import ProjectGate from '../components/ProjectGate.jsx';
import { useProject } from '../context/ProjectContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useAsync, useAction } from '../hooks/useAsync.js';
import { get, upload } from '../services/api.js';
import { PageHeader, Card, Table, Modal, Field, StatusBadge, Loading, ErrorState, EmptyState, Spinner } from '../components/ui.jsx';
import { ago } from '../services/format.js';

export default function Deployments() { return <ProjectGate>{(p) => <Inner project={p} />}</ProjectGate>; }

const HINTS = {
  static: 'A zip with index.html at its root.', react: 'A zip with package.json and a "build" script (Vite or Create React App).',
  node: 'A zip with package.json and a "start" script. Listen on process.env.PORT (3000) and 0.0.0.0.', flask: 'A zip with requirements.txt and app.py exposing "app". Gunicorn is added automatically.',
};

function Inner({ project }) {
  const toast = useToast(); const nav = useNavigate(); const { canManage } = useProject();
  const list = useAsync(() => get(`/projects/${project.id}/deployments`), [project.id], { pollMs: 4000 });
  const dbs = useAsync(() => get(`/projects/${project.id}/databases`), [project.id]);
  const [modal, setModal] = useState(false); const [busy, run] = useAction(toast);
  const [f, setF] = useState({ name: '', runtime: 'static', sourceType: 'upload', repoUrl: '', branch: '', entrypoint: '', databaseId: '', env: '' });
  const [file, setFile] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    let env;
    if (f.env.trim()) {
      try { env = Object.fromEntries(f.env.trim().split('\n').filter(Boolean).map((l) => { const i = l.indexOf('='); if (i < 1) throw new Error(`Invalid line: ${l}`); return [l.slice(0, i).trim(), l.slice(i + 1)]; })); }
      catch (x) { toast.error(x.message); return; }
    }
    if (f.sourceType === 'upload' && !file) { toast.error('Choose a .zip file with your source code'); return; }
    const form = new FormData();
    form.append('name', f.name); form.append('runtime', f.runtime); form.append('sourceType', f.sourceType);
    if (f.sourceType === 'upload') form.append('source', file); else { form.append('repoUrl', f.repoUrl); if (f.branch) form.append('branch', f.branch); }
    if (f.runtime === 'flask' && f.entrypoint) form.append('entrypoint', f.entrypoint);
    if (f.databaseId) form.append('databaseId', f.databaseId);
    if (env) form.append('env', JSON.stringify(env));
    const d = await run(() => upload(`/projects/${project.id}/deployments`, form), 'Deployment queued');
    if (d) { setModal(false); nav(`/app/deployments/${d.id}`); }
  };

  return (
    <>
      <PageHeader title="Deployments" description="Source code is validated, built into a Docker image, started with resource limits, health-checked and published at a unique URL."
        actions={canManage && <button className="btn-primary" onClick={() => setModal(true)}><Plus size={16} /> New deployment</button>} />
      <Card pad={false}>
        {list.loading ? <Loading /> : list.error ? <ErrorState error={list.error} retry={list.reload} /> : (
          <Table rows={list.data} onRow={(d) => nav(`/app/deployments/${d.id}`)}
            empty={<EmptyState title="No deployments yet" text="Deploy a static site, React app, Node.js server or Flask app." action={canManage && <button className="btn-primary" onClick={() => setModal(true)}>New deployment</button>} />}
            columns={[
              { label: 'Name', render: (d) => <span className="font-medium">{d.name}</span> }, { label: 'Runtime', key: 'runtime' },
              { label: 'Status', render: (d) => <div><StatusBadge status={d.status} />{d.status_message && <div className="mt-1 max-w-[18rem] truncate text-xs text-amber-300" title={d.status_message}>{d.status_message}</div>}</div> },
              { label: 'URL', render: (d) => (d.status === 'running' ? <a href={d.public_url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="flex items-center gap-1 text-signal-400 hover:underline">{d.public_url.replace(/^https?:\/\//, '')}<ExternalLink size={13} /></a> : <span className="text-ink-400">-</span>) },
              { label: 'Updated', render: (d) => ago(d.updated_at) },
            ]} />
        )}
      </Card>
      {modal && (
        <Modal wide title="New deployment" onClose={() => setModal(false)} footer={<><button className="btn-secondary" onClick={() => setModal(false)}>Cancel</button><button form="df" className="btn-primary" disabled={busy}>{busy && <Spinner size={14} />}Deploy</button></>}>
          <form id="df" onSubmit={submit}>
            <div className="grid gap-x-4 sm:grid-cols-2">
              <Field label="Name" hint="Lowercase letters, numbers and hyphens."><input className="input mt-1.5" required pattern="[a-z0-9][a-z0-9\-]{1,38}" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus /></Field>
              <Field label="Runtime"><select className="input mt-1.5" value={f.runtime} onChange={(e) => setF({ ...f, runtime: e.target.value })}><option value="static">Static HTML/CSS/JS</option><option value="react">React</option><option value="node">Node.js</option><option value="flask">Python Flask</option></select></Field>
            </div>
            <p className="-mt-2 mb-4 text-xs text-ink-400">{HINTS[f.runtime]}</p>
            <Field label="Source"><select className="input mt-1.5" value={f.sourceType} onChange={(e) => setF({ ...f, sourceType: e.target.value })}><option value="upload">Upload .zip</option><option value="github">Public GitHub repository</option></select></Field>
            {f.sourceType === 'upload'
              ? <Field label="Source archive (.zip)"><input type="file" accept=".zip,application/zip" className="input mt-1.5 file:mr-3 file:rounded file:border-0 file:bg-abyss-600 file:px-3 file:py-1 file:text-ink-100" onChange={(e) => setFile(e.target.files[0])} /></Field>
              : <div className="grid gap-x-4 sm:grid-cols-2"><Field label="Repository URL"><input className="input mt-1.5" placeholder="https://github.com/owner/repo" required value={f.repoUrl} onChange={(e) => setF({ ...f, repoUrl: e.target.value })} /></Field><Field label="Branch (optional)"><input className="input mt-1.5" value={f.branch} onChange={(e) => setF({ ...f, branch: e.target.value })} /></Field></div>}
            {f.runtime === 'flask' && <Field label="Entrypoint" hint="module:variable, default app:app"><input className="input mt-1.5 font-mono" placeholder="app:app" value={f.entrypoint} onChange={(e) => setF({ ...f, entrypoint: e.target.value })} /></Field>}
            <Field label="Database (optional)" hint="Injects DATABASE_URL and PG* variables into the app."><select className="input mt-1.5" value={f.databaseId} onChange={(e) => setF({ ...f, databaseId: e.target.value })}><option value="">None</option>{(dbs.data || []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
            <Field label="Environment variables (optional)" hint="One KEY=value per line. Values are stored encrypted and never shown again."><textarea className="input mt-1.5 h-20 font-mono" value={f.env} onChange={(e) => setF({ ...f, env: e.target.value })} /></Field>
          </form>
        </Modal>
      )}
    </>
  );
}
