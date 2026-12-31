import { useState } from 'react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useToast } from '../../context/ToastContext.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { useAsync, useAction } from '../../hooks/useAsync.js';
import { get, patch, put, post } from '../../services/api.js';
import { PageHeader, Card, Stat, Table, StatusBadge, Loading, ErrorState, EmptyState, Modal, Field, Confirm, Spinner } from '../../components/ui.jsx';
import { bytes, pct, when } from '../../services/format.js';
import { ChartTheme } from '../Monitoring.jsx';

// Generic list page: loads an /admin endpoint and renders the given columns.
function ListPage({ title, description, path, columns, poll = 0, actions, empty = 'Nothing to show yet' }) {
  const q = useAsync(() => get(`/admin/${path}`), [path], { pollMs: poll });
  return (
    <>
      <PageHeader title={title} description={description} actions={actions} />
      <Card pad={false}>{q.loading ? <Loading /> : q.error ? <ErrorState error={q.error} retry={q.reload} /> : <Table rows={q.data} columns={typeof columns === 'function' ? columns(q.reload) : columns} empty={<EmptyState title={empty} />} />}</Card>
    </>
  );
}

export function AdminDashboard() {
  const o = useAsync(() => get('/admin/overview'), [], { pollMs: 10000 });
  const f = useAsync(() => get('/admin/deployment-failures?limit=8'), [], { pollMs: 10000 });
  if (o.loading) return <Loading />;
  if (o.error) return <ErrorState error={o.error} retry={o.reload} />;
  const d = o.data;
  return (
    <>
      <PageHeader title="Platform dashboard" description="Live totals read from the platform database." />
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Registered users" value={d.users} hint={`${d.suspendedUsers} suspended`} />
        <Stat label="Tenants / projects" value={`${d.tenants} / ${d.projects}`} />
        <Stat label="Storage consumed" value={bytes(d.storageBytes)} hint={`${d.buckets} bucket(s)`} />
        <Stat label="Databases" value={d.databases} hint={`${d.computeInstances} compute instance(s)`} />
        <Stat label="Deployed applications" value={d.deployments.total} />
        <Stat label="Running" value={d.deployments.running} />
        <Stat label="Stopped" value={d.deployments.stopped} hint={`${d.deployments.inProgress} in progress`} />
        <Stat label="Failed" value={d.deployments.failed} hint={`${d.failedRuns} failed run(s) overall`} tone={d.deployments.failed ? 'bad' : undefined} />
      </div>
      <Card title="Recent deployment failures" pad={false}>
        {f.data && <Table rows={f.data} empty={<EmptyState title="No failed deployments" />} columns={[{ label: 'When', render: (r) => when(r.started_at) }, { label: 'Tenant', key: 'tenant_name' }, { label: 'Application', render: (r) => `${r.deployment_name} v${r.version}` }, { label: 'Error', render: (r) => <span className="text-xs text-red-300">{r.error}</span> }]} />}
      </Card>
    </>
  );
}

export function AdminUsers() {
  const toast = useToast(); const { user: me } = useAuth(); const [busy, run] = useAction(toast); const [t, setT] = useState(null);
  return <>
    <ListPage title="Users" description="Suspending an account signs the user out everywhere immediately." path="users" columns={(reload) => [
      { label: 'Name', key: 'full_name' }, { label: 'Email', key: 'email' }, { label: 'Role', key: 'role' }, { label: 'Status', render: (u) => <StatusBadge status={u.status} /> }, { label: 'Last sign-in', render: (u) => when(u.last_login_at) },
      { label: '', render: (u) => u.id === me.id ? <span className="text-xs text-ink-400">You</span> : <div className="flex gap-1">
        <button className={u.status === 'active' ? 'btn-danger' : 'btn-secondary'} onClick={() => setT({ u, status: u.status === 'active' ? 'suspended' : 'active', reload })}>{u.status === 'active' ? 'Suspend' : 'Reactivate'}</button>
        <button className="btn-ghost" onClick={() => setT({ u, role: u.role === 'super_admin' ? 'user' : 'super_admin', reload })}>{u.role === 'super_admin' ? 'Remove admin' : 'Make admin'}</button></div> }]} />
    {t && <Confirm danger={t.status === 'suspended' || t.role === 'user'} title={t.status ? `${t.status === 'suspended' ? 'Suspend' : 'Reactivate'} ${t.u.email}?` : `Change role of ${t.u.email}?`} message={t.status === 'suspended' ? 'The user loses access immediately.' : t.role ? `Role will become ${t.role}.` : 'Access will be restored.'} busy={busy} onClose={() => setT(null)}
      onConfirm={async () => { const ok = await run(() => patch(`/admin/users/${t.u.id}`, t.status ? { status: t.status } : { role: t.role }), 'Account updated'); if (ok) { t.reload(); setT(null); } }} />}
  </>;
}

export function AdminTenants() {
  const toast = useToast(); const [busy, run] = useAction(toast); const [edit, setEdit] = useState(null);
  const open = async (t) => { const r = await run(() => get(`/admin/quotas/${t.id}`)); if (r) setEdit({ t, q: r.quota, usage: r.usage }); };
  const FIELDS = [['maxProjects', 'Projects'], ['maxStorageBytes', 'Storage (bytes)'], ['maxBuckets', 'Buckets'], ['maxDeployments', 'Deployments'], ['maxComputeInstances', 'Compute instances'], ['maxDatabases', 'Databases']];
  return <>
    <ListPage title="Tenants" description="Each user has one workspace (tenant). Click Quotas to change its resource limits." path="tenants" columns={[{ label: 'Workspace', key: 'name' }, { label: 'Owner', key: 'owner_email' }, { label: 'Projects', key: 'projects' }, { label: 'Deployments', key: 'deployments' }, { label: 'Storage', render: (t) => bytes(t.storage_bytes) }, { label: 'Status', render: (t) => <StatusBadge status={t.status} /> }, { label: '', render: (t) => <button className="btn-secondary" onClick={() => open(t)}>Quotas</button> }]} />
    {edit && <Modal wide title={`Quotas: ${edit.t.name}`} onClose={() => setEdit(null)} footer={<><button className="btn-secondary" onClick={() => setEdit(null)}>Cancel</button><button form="qf" className="btn-primary" disabled={busy}>{busy && <Spinner size={14} />}Save quotas</button></>}>
      <form id="qf" className="grid gap-x-4 sm:grid-cols-2" onSubmit={async (e) => { e.preventDefault(); const body = Object.fromEntries(FIELDS.map(([k]) => [k, Number(edit.q[k])])); const ok = await run(() => put(`/admin/quotas/${edit.t.id}`, body), 'Quotas updated'); if (ok) setEdit(null); }}>
        {FIELDS.map(([k, l]) => <Field key={k} label={l} hint={`Currently using ${k === 'maxStorageBytes' ? bytes(edit.usage.storageBytes) : edit.usage[{ maxProjects: 'projects', maxBuckets: 'buckets', maxDeployments: 'deployments', maxComputeInstances: 'computeInstances', maxDatabases: 'databases' }[k]]}`}><input className="input mt-1.5" type="number" min="0" required value={edit.q[k]} onChange={(e) => setEdit({ ...edit, q: { ...edit.q, [k]: e.target.value } })} /></Field>)}
      </form>
    </Modal>}
  </>;
}

export const AdminProjects = () => <ListPage title="Projects" path="projects" columns={[{ label: 'Project', key: 'name' }, { label: 'Tenant', key: 'tenant_name' }, { label: 'Created', render: (p) => when(p.created_at) }]} />;
export const AdminStorage = () => <ListPage title="Storage" description="Buckets across all tenants. File contents are never shown here." path="storage" columns={[{ label: 'Bucket', key: 'name' }, { label: 'Tenant', key: 'tenant_name' }, { label: 'Project', key: 'project_name' }, { label: 'Access', key: 'visibility' }, { label: 'Files', key: 'file_count' }, { label: 'Size', render: (b) => bytes(b.size_bytes) }]} />;

export function AdminDeployments() {
  const toast = useToast(); const [busy, run] = useAction(toast);
  return <ListPage title="Deployments" description="All applications on the platform. Failed deployments show the reason." path="deployments" poll={5000} columns={(reload) => [{ label: 'Application', key: 'name' }, { label: 'Tenant', key: 'tenant_name' }, { label: 'Runtime', key: 'runtime' }, { label: 'Status', render: (d) => <div><StatusBadge status={d.status} />{d.status_message && <div className="mt-1 max-w-xs truncate text-xs text-amber-300" title={d.status_message}>{d.status_message}</div>}</div> }, { label: 'CPU', render: (d) => (d.status === 'running' && d.last_stats ? pct(d.last_stats.cpuPercent) : '-') }, { label: '', render: (d) => d.status === 'running' && <button className="btn-danger" disabled={busy} onClick={() => run(async () => { await post(`/admin/deployments/${d.id}/stop`); reload(); }, 'Stop queued')}>Stop</button> }]} />;
}
export const AdminCompute = () => <ListPage title="Compute resources" description="Every container workload, with the latest Docker stats." path="compute" poll={5000} columns={[{ label: 'Instance', key: 'name' }, { label: 'Tenant', key: 'tenant_name' }, { label: 'Image', key: 'image', className: 'font-mono text-xs' }, { label: 'Status', render: (c) => <StatusBadge status={c.status} /> }, { label: 'CPU', render: (c) => (c.status === 'running' && c.last_stats ? pct(c.last_stats.cpuPercent) : '-') }, { label: 'Memory', render: (c) => (c.status === 'running' && c.last_stats ? bytes(c.last_stats.memUsageBytes) : '-') }]} />;
export const AdminDatabases = () => <ListPage title="Databases" description="Metadata only. Credentials are never visible to administrators." path="databases" columns={[{ label: 'Name', key: 'name' }, { label: 'Tenant', key: 'tenant_name' }, { label: 'Project', key: 'project_name' }, { label: 'Status', render: (d) => <StatusBadge status={d.status} /> }, { label: 'Size', render: (d) => bytes(d.size_bytes) }]} />;
export const AdminAudit = () => <ListPage title="Audit logs" description="Security-relevant events across the platform, newest first." path="audit-logs?limit=200" columns={[{ label: 'When', render: (l) => when(l.created_at) }, { label: 'User', key: 'user_email' }, { label: 'Action', key: 'action', className: 'font-mono text-xs' }, { label: 'Resource', render: (l) => `${l.resource_type || ''} ${(l.resource_id || '').slice(0, 8)}` }, { label: 'IP', key: 'ip' }]} />;

export function AdminMonitoring() {
  const m = useAsync(() => get('/admin/monitoring'), [], { pollMs: 10000 });
  if (m.loading) return <Loading />;
  if (m.error) return <ErrorState error={m.error} retry={m.reload} />;
  const { host, overview: o, containers, availability, perTenant } = m.data;
  const live = containers.filter((c) => c.stats);
  return <>
    <PageHeader title="Platform monitoring" description={`Host figures source: ${host.source}. Container figures come from Docker via the worker. Grafana (localhost:3001) has historical charts.`} />
    <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
      <Stat label="Host CPU" value={pct(host.cpuPercent)} /><Stat label="Host RAM" value={pct(host.memPercent)} hint={host.memTotalBytes ? `of ${bytes(host.memTotalBytes)}` : undefined} /><Stat label="Disk" value={pct(host.diskPercent)} />
      <Stat label="Applications up" value={`${availability.filter((a) => a.healthy).length} / ${availability.length}`} tone={availability.some((a) => !a.healthy) ? 'bad' : undefined} />
    </div>
    <div className="mb-6 grid gap-6 lg:grid-cols-2">
      <Card title="Container CPU (%)">{live.length ? <div className="h-56"><ResponsiveContainer><BarChart data={live.map((c) => ({ name: c.name, cpu: c.stats.cpuPercent }))}><CartesianGrid stroke={ChartTheme.grid} vertical={false} /><XAxis dataKey="name" stroke={ChartTheme.axis} fontSize={11} /><YAxis stroke={ChartTheme.axis} fontSize={11} /><Tooltip contentStyle={ChartTheme.tip} /><Bar dataKey="cpu" fill="#34d6ee" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></div> : <EmptyState title="No running containers reporting" />}</Card>
      <Card title="Storage by tenant (MB)"><div className="h-56"><ResponsiveContainer><AreaChart data={perTenant.map((t) => ({ name: t.name.slice(0, 14), mb: +(t.storage_bytes / 1048576).toFixed(2) }))}><CartesianGrid stroke={ChartTheme.grid} vertical={false} /><XAxis dataKey="name" stroke={ChartTheme.axis} fontSize={11} /><YAxis stroke={ChartTheme.axis} fontSize={11} /><Tooltip contentStyle={ChartTheme.tip} /><Area dataKey="mb" stroke="#2f7bff" fill="#2f7bff22" /></AreaChart></ResponsiveContainer></div></Card>
    </div>
    <Card title="Running containers" pad={false}><Table rows={containers} rowKey={(c) => c.kind + c.id} empty={<EmptyState title="No containers" />} columns={[{ label: 'Name', key: 'name' }, { label: 'Type', key: 'kind' }, { label: 'Status', render: (c) => <StatusBadge status={c.status} /> }, { label: 'CPU', render: (c) => (c.stats ? pct(c.stats.cpuPercent) : '-') }, { label: 'Memory', render: (c) => (c.stats ? bytes(c.stats.memUsageBytes) : '-') }]} /></Card>
  </>;
}

export function AdminSettings() {
  const s = useAsync(() => get('/admin/settings'), []);
  if (s.loading) return <Loading />;
  if (s.error) return <ErrorState error={s.error} retry={s.reload} />;
  const d = s.data;
  const rows = [['Environment', d.environment], ['Apps domain', `*.${d.appsDomain}:${d.appsPublicPort}`], ['HTTPS', d.tlsEnabled ? 'enabled' : 'not configured'], ['Max upload', bytes(d.limits.maxUploadBytes)], ['Max source zip', bytes(d.limits.maxSourceZipBytes)], ['Max extracted source', bytes(d.limits.maxExtractedBytes)], ['App defaults', `${d.appDefaults.cpus} CPU, ${d.appDefaults.memoryMb} MB`], ['Build limits', `${d.appDefaults.buildMemoryMb} MB, ${Math.round(d.appDefaults.buildTimeoutMs / 1000)} s`], ['npm lifecycle scripts', d.appDefaults.npmIgnoreScripts ? 'disabled during builds' : 'enabled'],
    ['Default quota', `${d.defaultQuota.maxProjects} projects · ${bytes(d.defaultQuota.maxStorageBytes)} · ${d.defaultQuota.maxBuckets} buckets · ${d.defaultQuota.maxDeployments} deployments · ${d.defaultQuota.maxComputeInstances} compute · ${d.defaultQuota.maxDatabases} databases`], ['Compute image allowlist', d.computeImageAllowlist.join(', ')]];
  return <><PageHeader title="System settings" description={d.note} /><Card><dl className="grid gap-4 text-sm sm:grid-cols-2">{rows.map(([k, v]) => <div key={k}><dt className="text-ink-400">{k}</dt><dd className="mt-0.5 break-words">{v}</dd></div>)}</dl></Card></>;
}
