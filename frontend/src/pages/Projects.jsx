import { useState } from 'react';
import { Plus, Trash2, UserPlus } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { useProject } from '../context/ProjectContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useAsync, useAction } from '../hooks/useAsync.js';
import { get, post, del } from '../services/api.js';
import { PageHeader, Card, Table, Modal, Confirm, Field, Loading, ErrorState, Spinner } from '../components/ui.jsx';

export default function Projects() {
  const toast = useToast(); const { projects, project, setProjectId, reload } = useProject(); const { tenants } = useAuth();
  const [modal, setModal] = useState(false); const [f, setF] = useState({ name: '', description: '' }); const [busy, run] = useAction(toast);
  const [target, setTarget] = useState(null); const [m, setM] = useState({ email: '', role: 'project_member' });
  const members = useAsync(() => (project ? get(`/projects/${project.id}/members`) : []), [project?.id]);
  const owner = tenants.some((t) => t.role === 'owner');
  const admin = project && ['owner', 'project_admin'].includes(project.role);

  const create = async (e) => {
    e.preventDefault();
    const p = await run(() => post('/projects', f), 'Project created');
    if (p) { setModal(false); setF({ name: '', description: '' }); await reload(); setProjectId(p.id); }
  };
  return (
    <>
      <PageHeader title="Projects" description="Projects group resources and control who can use them. Members only see the projects they are added to." actions={owner && <button className="btn-primary" onClick={() => setModal(true)}><Plus size={16} /> New project</button>} />
      <Card pad={false} className="mb-6">
        <Table rows={projects} columns={[{ label: 'Project', render: (p) => <span className="font-medium">{p.name}{p.id === project?.id && <span className="ml-2 text-xs text-tide-400">selected</span>}</span> }, { label: 'Description', key: 'description', className: 'text-ink-300' }, { label: 'Your role', key: 'role' },
          { label: '', render: (p) => <div className="flex gap-1">{p.id !== project?.id && <button className="btn-secondary" onClick={() => setProjectId(p.id)}>Select</button>}{p.role === 'owner' && <button className="btn-ghost text-red-300" aria-label={`Delete ${p.name}`} onClick={() => setTarget(p)}><Trash2 size={16} /></button>}</div> }]} />
      </Card>
      {project && (
        <Card title={`Members of ${project.name}`} pad={false}>
          {admin && <form className="flex flex-wrap items-end gap-3 border-b border-abyss-600/70 p-4" onSubmit={async (e) => { e.preventDefault(); const ok = await run(() => post(`/projects/${project.id}/members`, m), 'Member added'); if (ok) { setM({ ...m, email: '' }); members.reload(); } }}>
            <div className="min-w-[14rem] flex-1"><label className="label" htmlFor="me">Email of a registered user</label><input id="me" className="input" type="email" required value={m.email} onChange={(e) => setM({ ...m, email: e.target.value })} /></div>
            <div><label className="label" htmlFor="mr">Role</label><select id="mr" className="input" value={m.role} onChange={(e) => setM({ ...m, role: e.target.value })}><option value="project_member">Project member (read & use)</option><option value="project_admin">Project administrator</option></select></div>
            <button className="btn-primary" disabled={busy}><UserPlus size={15} /> Add</button>
          </form>}
          {members.loading ? <Loading /> : members.error ? <ErrorState error={members.error} /> : <Table rows={members.data} empty={<p className="p-6 text-sm text-ink-300">Only workspace owners and administrators have access so far.</p>} columns={[{ label: 'Name', key: 'full_name' }, { label: 'Email', key: 'email' }, { label: 'Role', key: 'role' }, { label: '', render: (u) => admin && <button className="btn-ghost text-red-300" aria-label={`Remove ${u.email}`} onClick={async () => { const ok = await run(() => del(`/projects/${project.id}/members/${u.id}`), 'Member removed'); if (ok) members.reload(); }}><Trash2 size={16} /></button> }]} />}
        </Card>
      )}
      {modal && <Modal title="New project" onClose={() => setModal(false)} footer={<><button className="btn-secondary" onClick={() => setModal(false)}>Cancel</button><button form="pf" className="btn-primary" disabled={busy}>{busy && <Spinner size={14} />}Create project</button></>}>
        <form id="pf" onSubmit={create}><Field label="Name"><input className="input mt-1.5" required minLength={2} maxLength={60} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus /></Field><Field label="Description (optional)"><input className="input mt-1.5" maxLength={300} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field></form>
      </Modal>}
      {target && <Confirm danger title={`Delete ${target.name}?`} message="The project must be empty: delete its buckets, instances, deployments and databases first." confirmLabel="Delete project" busy={busy} onClose={() => setTarget(null)} onConfirm={async () => { const ok = await run(() => del(`/projects/${target.id}`), 'Project deleted'); if (ok) { setTarget(null); reload(); } else setTarget(null); }} />}
    </>
  );
}
