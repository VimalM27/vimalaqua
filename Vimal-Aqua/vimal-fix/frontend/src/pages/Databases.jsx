import { useState } from 'react';
import { Plus, Trash2, KeyRound } from 'lucide-react';
import ProjectGate from '../components/ProjectGate.jsx';
import { useProject } from '../context/ProjectContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useAsync, useAction } from '../hooks/useAsync.js';
import { get, post, del } from '../services/api.js';
import { PageHeader, Card, Table, Modal, Confirm, Field, StatusBadge, Loading, ErrorState, EmptyState, CopyBox, Spinner } from '../components/ui.jsx';
import { bytes, when } from '../services/format.js';

export default function Databases() { return <ProjectGate>{(p) => <Inner project={p} />}</ProjectGate>; }

function Inner({ project }) {
  const toast = useToast(); const { canManage } = useProject();
  const list = useAsync(() => get(`/projects/${project.id}/databases`), [project.id]);
  const [modal, setModal] = useState(false); const [name, setName] = useState(''); const [busy, run] = useAction(toast);
  const [secret, setSecret] = useState(null); const [detail, setDetail] = useState(null); const [target, setTarget] = useState(null);

  const create = async (e) => {
    e.preventDefault();
    const r = await run(() => post(`/projects/${project.id}/databases`, { name }));
    if (r) { setModal(false); setName(''); setSecret(r); list.reload(); }
  };
  const open = async (d) => { const r = await run(() => get(`/databases/${d.id}`)); if (r) setDetail(r); };
  return (
    <>
      <PageHeader title="Databases" description="Private PostgreSQL databases on a separate database server. Credentials are shown once and stored encrypted."
        actions={canManage && <button className="btn-primary" onClick={() => setModal(true)}><Plus size={16} /> Create database</button>} />
      <Card pad={false}>
        {list.loading ? <Loading /> : list.error ? <ErrorState error={list.error} retry={list.reload} /> : (
          <Table rows={list.data} onRow={open} empty={<EmptyState title="No databases yet" text="Create a PostgreSQL database and attach it to a deployment." action={canManage && <button className="btn-primary" onClick={() => setModal(true)}>Create database</button>} />}
            columns={[{ label: 'Name', render: (d) => <span className="font-medium">{d.name}</span> }, { label: 'Engine', key: 'engine' }, { label: 'Status', render: (d) => <StatusBadge status={d.status} /> }, { label: 'Database', render: (d) => <span className="font-mono text-xs">{d.connection.database}</span> }, { label: 'Created', render: (d) => when(d.created_at) }]} />
        )}
      </Card>
      {modal && <Modal title="Create PostgreSQL database" onClose={() => setModal(false)} footer={<><button className="btn-secondary" onClick={() => setModal(false)}>Cancel</button><button form="dbf" className="btn-primary" disabled={busy}>{busy && <Spinner size={14} />}Create database</button></>}>
        <form id="dbf" onSubmit={create}><Field label="Name" hint="Lowercase letters, numbers and hyphens."><input className="input mt-1.5" required pattern="[a-z0-9][a-z0-9\-]{1,38}" value={name} onChange={(e) => setName(e.target.value)} autoFocus /></Field></form>
      </Modal>}
      {secret && <Modal title="Save your database password" onClose={() => setSecret(null)} footer={<button className="btn-primary" onClick={() => setSecret(null)}>I have saved it</button>}>
        <p className="mb-3 text-sm text-amber-200">{secret.passwordNotice}</p>
        <label className="label">Username</label><div className="mb-3"><CopyBox value={secret.connection.username} /></div>
        <label className="label">Password</label><div className="mb-3"><CopyBox value={secret.password} secret /></div>
        <label className="label">Connection URL for applications on UnifiedCloud</label><CopyBox value={secret.connection.urlTemplateInternal.replace('<password>', secret.password)} secret />
      </Modal>}
      {detail && <Modal wide title={detail.name} onClose={() => setDetail(null)} footer={<>
        {canManage && <button className="btn-secondary" disabled={busy} onClick={async () => { const r = await run(() => post(`/databases/${detail.id}/rotate-credentials`)); if (r) { setDetail(null); setSecret({ ...r, connection: detail.connection }); } }}><KeyRound size={15} /> Rotate password</button>}
        {canManage && <button className="btn-danger" onClick={() => { setTarget(detail); setDetail(null); }}><Trash2 size={15} /> Delete</button>}
        <button className="btn-secondary" onClick={() => setDetail(null)}>Close</button></>}>
        <dl className="grid gap-4 text-sm sm:grid-cols-2">
          {[['Status', <StatusBadge status={detail.status} />], ['Size on disk', bytes(detail.size_bytes)], ['Database', detail.connection.database], ['Username', detail.connection.username], ['Password last rotated', when(detail.credentials?.rotated_at)], ['Password fingerprint', detail.credentials?.secret_fingerprint]].map(([k, v]) => <div key={k}><dt className="text-ink-400">{k}</dt><dd className="mt-0.5 font-mono text-xs text-ink-100">{v}</dd></div>)}
        </dl>
        <h3 className="mb-2 mt-5 text-sm font-medium">Connect</h3>
        <div className="grid gap-3 text-sm">
          <div><div className="mb-1 text-ink-300">From deployed apps ({detail.connection.internal.host}:{detail.connection.internal.port})</div><CopyBox value={detail.connection.urlTemplateInternal} /></div>
          <div><div className="mb-1 text-ink-300">From your computer ({detail.connection.external.host}:{detail.connection.external.port}, local development only)</div><CopyBox value={`postgresql://${detail.connection.username}:<password>@${detail.connection.external.host}:${detail.connection.external.port}/${detail.connection.database}`} /></div>
        </div>
        <h3 className="mb-2 mt-5 text-sm font-medium">Attached deployments</h3>
        {detail.attachedDeployments.length ? <ul className="text-sm">{detail.attachedDeployments.map((a) => <li key={a.id} className="flex items-center gap-2">{a.name} <StatusBadge status={a.status} /></li>)}</ul> : <p className="text-sm text-ink-300">None. Choose this database when creating a deployment.</p>}
      </Modal>}
      {target && <Confirm danger title={`Delete ${target.name}?`} message="All data in this database is permanently deleted." confirmLabel="Delete database" busy={busy} onClose={() => setTarget(null)} onConfirm={async () => { const ok = await run(() => del(`/databases/${target.id}`), 'Database deleted'); if (ok) { setTarget(null); list.reload(); } }} />}
    </>
  );
}
