import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Folder, Trash2 } from 'lucide-react';
import ProjectGate from '../components/ProjectGate.jsx';
import { useProject } from '../context/ProjectContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useAsync, useAction } from '../hooks/useAsync.js';
import { get, post, del } from '../services/api.js';
import { PageHeader, Card, Table, Modal, Confirm, Field, Loading, ErrorState, EmptyState, Spinner } from '../components/ui.jsx';
import { bytes, when } from '../services/format.js';

export default function Storage() { return <ProjectGate>{(p) => <Inner project={p} />}</ProjectGate>; }

function Inner({ project }) {
  const toast = useToast(); const nav = useNavigate(); const { canManage } = useProject();
  const list = useAsync(() => get(`/projects/${project.id}/buckets`), [project.id]);
  const usage = useAsync(() => get(`/projects/${project.id}/storage/usage`), [project.id]);
  const [modal, setModal] = useState(false); const [form, setForm] = useState({ name: '', visibility: 'private' });
  const [target, setTarget] = useState(null); const [busy, run] = useAction(toast);

  const create = async (e) => {
    e.preventDefault();
    const ok = await run(() => post(`/projects/${project.id}/buckets`, form), 'Bucket created');
    if (ok) { setModal(false); setForm({ name: '', visibility: 'private' }); list.reload(); usage.reload(); }
  };
  const remove = async () => {
    const ok = await run(() => del(`/buckets/${target.id}?force=true`), 'Bucket deleted');
    if (ok) { setTarget(null); list.reload(); usage.reload(); }
  };
  return (
    <>
      <PageHeader title="Cloud Storage" description="Buckets hold your files. Private buckets are only reachable by project members; public-read buckets serve files without sign-in."
        actions={canManage && <button className="btn-primary" onClick={() => setModal(true)}><Plus size={16} /> Create bucket</button>} />
      {usage.data && <div className="mb-5 text-sm text-ink-300">Workspace usage: <span className="text-ink-100">{bytes(usage.data.tenantBytes)}</span> of {bytes(usage.data.quotaBytes)} · this project: {bytes(usage.data.projectBytes)}</div>}
      <Card pad={false}>
        {list.loading ? <Loading /> : list.error ? <ErrorState error={list.error} retry={list.reload} /> : (
          <Table rows={list.data} onRow={(b) => nav(`/app/storage/${b.id}`)}
            empty={<EmptyState title="No buckets yet" text="Create a bucket, then upload files into it." action={canManage && <button className="btn-primary" onClick={() => setModal(true)}>Create bucket</button>} />}
            columns={[
              { label: 'Name', render: (b) => <span className="flex items-center gap-2 font-medium"><Folder size={16} className="text-signal-400" />{b.name}</span> },
              { label: 'Access', key: 'visibility' }, { label: 'Files', key: 'file_count' }, { label: 'Size', render: (b) => bytes(b.size_bytes) }, { label: 'Created', render: (b) => when(b.created_at) },
              { label: '', render: (b) => canManage && <button className="btn-ghost text-red-300" aria-label={`Delete ${b.name}`} onClick={(e) => { e.stopPropagation(); setTarget(b); }}><Trash2 size={16} /></button> },
            ]} />
        )}
      </Card>
      {modal && (
        <Modal title="Create bucket" onClose={() => setModal(false)} footer={<><button className="btn-secondary" onClick={() => setModal(false)}>Cancel</button><button form="bf" className="btn-primary" disabled={busy}>{busy && <Spinner size={14} />}Create bucket</button></>}>
          <form id="bf" onSubmit={create}>
            <Field label="Bucket name" hint="3-40 characters: lowercase letters, numbers and hyphens."><input className="input mt-1.5" required pattern="[a-z0-9][a-z0-9\-]{2,39}" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus /></Field>
            <Field label="Access"><select className="input mt-1.5" value={form.visibility} onChange={(e) => setForm({ ...form, visibility: e.target.value })}><option value="private">Private (project members only)</option><option value="public-read">Public read (anyone with the link can read files)</option></select></Field>
          </form>
        </Modal>
      )}
      {target && <Confirm danger title={`Delete ${target.name}?`} message={`This permanently deletes the bucket and its ${target.file_count} file(s). This cannot be undone.`} confirmLabel="Delete bucket" busy={busy} onConfirm={remove} onClose={() => setTarget(null)} />}
    </>
  );
}
