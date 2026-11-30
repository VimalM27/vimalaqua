import { Link, useNavigate } from 'react-router-dom';
import { HardDrive, Rocket, Server, Database } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { useProject } from '../context/ProjectContext.jsx';
import { useAsync } from '../hooks/useAsync.js';
import { get, api } from '../services/api.js';
import { PageHeader, Stat, Card, UsageBar, Loading, ErrorState, StatusBadge, Table, EmptyState } from '../components/ui.jsx';
import { bytes } from '../services/format.js';

export default function Overview() {
  const { user, tenants } = useAuth();
  const { project } = useProject();
  const navigate = useNavigate();
  const tenantId = tenants[0]?.id;
  const t = useAsync(() => (tenantId ? get(`/tenants/${tenantId}`) : null), [tenantId]);
  const dep = useAsync(() => (project ? get(`/projects/${project.id}/deployments`) : []), [project?.id], { pollMs: 8000 });
  const health = useAsync(async () => { const r = await api('/health', { raw: true }); return (await r.json()).data; }, [], { pollMs: 20000 });

  return (
    <>
      <PageHeader title={`Welcome, ${user.full_name.split(' ')[0]}`} description={project ? `Project: ${project.name}. Everything you create lives under your workspace and counts against its quotas.` : 'Create a project to begin.'} />
      {t.loading ? <Loading /> : t.error ? <ErrorState error={t.error} retry={t.reload} /> : t.data && (
        <>
          <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Stat label="Storage used" value={bytes(t.data.usage.storageBytes)} hint={`of ${bytes(t.data.quota.maxStorageBytes)}`} />
            <Stat label="Deployments" value={t.data.usage.deployments} hint={`limit ${t.data.quota.maxDeployments}`} />
            <Stat label="Compute instances" value={t.data.usage.computeInstances} hint={`limit ${t.data.quota.maxComputeInstances}`} />
            <Stat label="Databases" value={t.data.usage.databases} hint={`limit ${t.data.quota.maxDatabases}`} />
          </div>
          <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
            <Card title="Applications" actions={<Link to="/app/deployments" className="btn-secondary">Deploy an app</Link>} pad={false}>
              <Table rows={dep.data || []} onRow={(r) => navigate(`/app/deployments/${r.id}`)}
                empty={<EmptyState title="No applications yet" text="Upload a zip or connect a GitHub repository to get a public URL." action={<Link to="/app/deployments" className="btn-primary">Create deployment</Link>} />}
                columns={[{ label: 'Name', key: 'name' }, { label: 'Runtime', key: 'runtime' }, { label: 'Status', render: (r) => <StatusBadge status={r.status} /> }]} />
            </Card>
            <div className="flex flex-col gap-6">
              <Card title="Workspace quotas">
                <div className="flex flex-col gap-4">
                  <UsageBar label="Storage" used={t.data.usage.storageBytes} max={t.data.quota.maxStorageBytes} format={bytes} />
                  <UsageBar label="Projects" used={t.data.usage.projects} max={t.data.quota.maxProjects} />
                  <UsageBar label="Buckets" used={t.data.usage.buckets} max={t.data.quota.maxBuckets} />
                </div>
              </Card>
              <Card title="Platform services">
                {health.data ? <div className="flex flex-col gap-2.5 text-sm">{Object.entries(health.data.checks).map(([k, v]) => <div key={k} className="flex items-center justify-between"><span className="text-ink-200">{k.replace(/([A-Z])/g, ' $1').toLowerCase()}</span><StatusBadge status={v} /></div>)}</div> : <Loading />}
              </Card>
            </div>
          </div>
          <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[[HardDrive, '/app/storage', 'Create a bucket'], [Rocket, '/app/deployments', 'Deploy an app'], [Server, '/app/compute', 'Launch compute'], [Database, '/app/databases', 'Create a database']].map(([I, to, l]) => (
              <Link key={to} to={to} className="card flex items-center gap-3 p-4 text-sm hover:border-signal-500/60"><I size={18} className="text-tide-400" />{l}</Link>
            ))}
          </div>
        </>
      )}
    </>
  );
}
