import { useState } from 'react';
import { Play, Square, RotateCw, Trash2, Plus } from 'lucide-react';
import ProjectGate from '../components/ProjectGate.jsx';
import { useProject } from '../context/ProjectContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useAsync, useAction } from '../hooks/useAsync.js';
import { get, post, del } from '../services/api.js';
import { PageHeader, Card, Table, Modal, Confirm, Field, StatusBadge, Loading, ErrorState, EmptyState, Spinner } from '../components/ui.jsx';
import { bytes, pct } from '../services/format.js';

export default function Compute() { return <ProjectGate>{(p) => <Inner project={p} />}</ProjectGate>; }

function Inner({ project }) {
  const toast = useToast(); const { canManage } = useProject();
  const list = useAsync(() => get(`/projects/${project.id}/compute`), [project.id], { pollMs: 4000 });
  const images = useAsync(() => get('/compute/images'), []);
  const [modal, setModal] = useState(false); const [target, setTarget] = useState(null); const [busy, run] = useAction(toast);
  const [f, setF] = useState({ name: '', image: '', command: '', cpuLimit: 0.25, memoryMb: 128 });

  const act = (i, a) => run(async () => { await post(`/compute/${i.id}/${a}`); list.refresh(); }, `${a[0].toUpperCase() + a.slice(1)} requested`);
  const create = async (e) => {
    e.preventDefault();
    const ok = await run(() => post(`/projects/${project.id}/compute`, { name: f.name, image: f.image || images.data.images[0], command: f.command || undefined, cpuLimit: Number(f.cpuLimit), memoryMb: Number(f.memoryMb) }), 'Instance is being created');
    if (ok) { setModal(false); list.reload(); }
  };
  return (
    <>
      <PageHeader title="Compute" description="Container workloads with enforced CPU and memory limits. These are Docker containers, not virtual machines; the platform's driver layer is designed so VMs can be added later."
        actions={canManage && <button className="btn-primary" onClick={() => setModal(true)}><Plus size={16} /> Create instance</button>} />
      <Card pad={false}>
        {list.loading ? <Loading /> : list.error ? <ErrorState error={list.error} retry={list.reload} /> : (
          <Table rows={list.data} empty={<EmptyState title="No compute instances" text="Launch a container from an approved image." action={canManage && <button className="btn-primary" onClick={() => setModal(true)}>Create instance</button>} />}
            columns={[
              { label: 'Name', render: (i) => <div><div className="font-medium">{i.name}</div><div className="font-mono text-xs text-ink-400">{i.image}</div></div> },
              { label: 'Status', render: (i) => <div><StatusBadge status={i.status} />{i.status_message && <div className="mt-1 max-w-[16rem] text-xs text-amber-300">{i.status_message}</div>}</div> },
              { label: 'Allocated', render: (i) => `${i.cpu_limit} CPU · ${i.memory_limit_mb} MB` },
              { label: 'CPU now', render: (i) => (i.status === 'running' && i.last_stats ? pct(i.last_stats.cpuPercent) : '-') },
              { label: 'Memory now', render: (i) => (i.status === 'running' && i.last_stats ? `${bytes(i.last_stats.memUsageBytes)} (${pct(i.last_stats.memPercent)})` : '-') },
              { label: '', render: (i) => canManage && (
                <div className="flex gap-1">
                  {i.status === 'stopped' && <button className="btn-ghost" aria-label="Start" title="Start" onClick={() => act(i, 'start')}><Play size={16} /></button>}
                  {i.status === 'running' && <button className="btn-ghost" aria-label="Stop" title="Stop" onClick={() => act(i, 'stop')}><Square size={16} /></button>}
                  {['running', 'stopped'].includes(i.status) && <button className="btn-ghost" aria-label="Restart" title="Restart" onClick={() => act(i, 'restart')}><RotateCw size={16} /></button>}
                  {i.status !== 'deleting' && <button className="btn-ghost text-red-300" aria-label="Delete" title="Delete" onClick={() => setTarget(i)}><Trash2 size={16} /></button>}
                </div>) },
            ]} />
        )}
      </Card>
      <p className="mt-3 text-xs text-ink-400">Usage figures come from Docker and refresh about every 20 seconds while an instance is running.</p>
      {modal && (
        <Modal title="Create compute instance" onClose={() => setModal(false)} footer={<><button className="btn-secondary" onClick={() => setModal(false)}>Cancel</button><button form="cf" className="btn-primary" disabled={busy}>{busy && <Spinner size={14} />}Create instance</button></>}>
          <form id="cf" onSubmit={create}>
            <Field label="Name" hint="Lowercase letters, numbers and hyphens."><input className="input mt-1.5" required pattern="[a-z0-9][a-z0-9\-]{1,38}" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus /></Field>
            <Field label="Image"><select className="input mt-1.5" value={f.image || images.data?.images[0] || ''} onChange={(e) => setF({ ...f, image: e.target.value })}>{(images.data?.images || []).map((i) => <option key={i}>{i}</option>)}</select></Field>
            <Field label="Command (optional)" hint="Leave empty for the image default. Idle images keep running with a no-op command."><input className="input mt-1.5 font-mono" value={f.command} onChange={(e) => setF({ ...f, command: e.target.value })} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="CPU cores"><select className="input mt-1.5" value={f.cpuLimit} onChange={(e) => setF({ ...f, cpuLimit: e.target.value })}>{[0.1, 0.25, 0.5, 1].map((c) => <option key={c}>{c}</option>)}</select></Field>
              <Field label="Memory (MB)"><select className="input mt-1.5" value={f.memoryMb} onChange={(e) => setF({ ...f, memoryMb: e.target.value })}>{[64, 128, 256, 512].map((c) => <option key={c}>{c}</option>)}</select></Field>
            </div>
          </form>
        </Modal>
      )}
      {target && <Confirm danger title={`Delete ${target.name}?`} message="The container is removed permanently." confirmLabel="Delete instance" busy={busy} onClose={() => setTarget(null)} onConfirm={async () => { const ok = await run(() => del(`/compute/${target.id}`), 'Deleting instance'); if (ok) { setTarget(null); list.refresh(); } }} />}
    </>
  );
}
