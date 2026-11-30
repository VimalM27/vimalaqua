import { useState } from 'react';
import { Plus, ExternalLink, Trash2, ShieldCheck } from 'lucide-react';
import ProjectGate from '../components/ProjectGate.jsx';
import { useProject } from '../context/ProjectContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useAsync, useAction } from '../hooks/useAsync.js';
import { get, post, del } from '../services/api.js';
import { PageHeader, Card, Table, Modal, Field, StatusBadge, Loading, ErrorState, EmptyState, CopyBox, Spinner } from '../components/ui.jsx';

export default function Networking() { return <ProjectGate>{(p) => <Inner project={p} />}</ProjectGate>; }

function Inner({ project }) {
  const toast = useToast(); const { canManage } = useProject();
  const net = useAsync(() => get(`/projects/${project.id}/networking`), [project.id], { pollMs: 8000 });
  const [modal, setModal] = useState(false); const [f, setF] = useState({ hostname: '', deploymentId: '' }); const [busy, run] = useAction(toast); const [info, setInfo] = useState(null);

  const add = async (e) => {
    e.preventDefault();
    const d = await run(() => post(`/projects/${project.id}/domains`, { hostname: f.hostname.trim().toLowerCase(), deploymentId: f.deploymentId || net.data.routes[0]?.id }));
    if (d) { setModal(false); setInfo(d); setF({ hostname: '', deploymentId: '' }); net.reload(); }
  };
  if (net.loading) return <Loading />;
  if (net.error) return <ErrorState error={net.error} retry={net.reload} />;
  const n = net.data;
  return (
    <>
      <PageHeader title="Networking" description={`Applications are routed by Traefik using hostnames under *.${n.appsDomain}. Custom domains need a DNS TXT record to prove ownership.`}
        actions={canManage && n.routes.length > 0 && <button className="btn-primary" onClick={() => setModal(true)}><Plus size={16} /> Map a domain</button>} />
      <Card title="Routes and ports" pad={false} className="mb-6">
        <Table rows={n.routes} empty={<EmptyState title="No routes yet" text="Deploy an application to get a route." />}
          columns={[{ label: 'Application', key: 'name' }, { label: 'Status', render: (r) => <StatusBadge status={r.status} /> }, { label: 'Public URL', render: (r) => (r.status === 'running' ? <a className="flex items-center gap-1 text-signal-400 hover:underline" href={r.public_url} target="_blank" rel="noreferrer">{r.public_url.replace(/^https?:\/\//, '')}<ExternalLink size={13} /></a> : '-') }, { label: 'Internal port', key: 'internal_port' }, { label: 'Health check', render: (r) => (r.last_health ? <StatusBadge status={r.last_health.ok ? 'up' : 'down'} /> : '-') }, { label: 'Custom domains', render: (r) => r.domains.join(', ') || '-' }]} />
      </Card>
      <Card title="Custom domains" pad={false} className="mb-6">
        <Table rows={n.domains} empty={<EmptyState title="No custom domains" text="Map a hostname you own to one of your applications." />}
          columns={[{ label: 'Hostname', key: 'hostname' }, { label: 'Verification', render: (d) => <StatusBadge status={d.status} /> }, { label: 'HTTPS', render: (d) => <StatusBadge status={n.tlsEnabled ? 'enabled' : 'not_configured'} /> },
            { label: '', render: (d) => canManage && <div className="flex gap-1">
              {d.status !== 'verified' && <button className="btn-secondary" disabled={busy} onClick={() => run(async () => { await post(`/domains/${d.id}/verify`); net.reload(); }, 'Domain verified')}><ShieldCheck size={15} /> Verify</button>}
              <button className="btn-ghost" onClick={() => setInfo(d)}>DNS setup</button>
              <button className="btn-ghost text-red-300" aria-label="Remove domain" onClick={() => run(async () => { await del(`/domains/${d.id}`); net.reload(); }, 'Domain removed')}><Trash2 size={16} /></button></div> }]} />
      </Card>
      <Card title="Network access controls"><ul className="flex flex-col gap-4">{n.policies.map((p) => <li key={p.name} className="flex flex-wrap items-start justify-between gap-2"><div className="max-w-xl"><div className="text-sm font-medium">{p.name}</div><div className="text-sm text-ink-300">{p.detail}</div></div><StatusBadge status={p.status} /></li>)}</ul></Card>
      {modal && <Modal title="Map a custom domain" onClose={() => setModal(false)} footer={<><button className="btn-secondary" onClick={() => setModal(false)}>Cancel</button><button form="nf" className="btn-primary" disabled={busy}>{busy && <Spinner size={14} />}Add domain</button></>}>
        <form id="nf" onSubmit={add}>
          <Field label="Hostname"><input className="input mt-1.5" placeholder="app.example.com" required value={f.hostname} onChange={(e) => setF({ ...f, hostname: e.target.value })} autoFocus /></Field>
          <Field label="Application"><select className="input mt-1.5" value={f.deploymentId || n.routes[0]?.id} onChange={(e) => setF({ ...f, deploymentId: e.target.value })}>{n.routes.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></Field>
        </form>
      </Modal>}
      {info && <Modal title={`DNS setup for ${info.hostname}`} onClose={() => setInfo(null)} footer={<button className="btn-primary" onClick={() => setInfo(null)}>Done</button>}>
        <p className="mb-3 text-sm text-ink-300">1. Create this TXT record, then press Verify:</p>
        <div className="mb-1 text-xs text-ink-400">Name</div><div className="mb-2"><CopyBox value={info.dnsInstructions.txt.name} /></div>
        <div className="mb-1 text-xs text-ink-400">Value</div><div className="mb-4"><CopyBox value={info.dnsInstructions.txt.value} /></div>
        <p className="text-sm text-ink-300">2. {info.dnsInstructions.route} HTTPS certificates require the production setup described in documentation/PRODUCTION.md.</p>
      </Modal>}
    </>
  );
}
