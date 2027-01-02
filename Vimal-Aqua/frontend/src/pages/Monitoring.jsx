import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import ProjectGate from '../components/ProjectGate.jsx';
import { useAsync } from '../hooks/useAsync.js';
import { get } from '../services/api.js';
import { PageHeader, Card, Stat, Table, StatusBadge, Loading, ErrorState, EmptyState } from '../components/ui.jsx';
import { bytes, pct, when } from '../services/format.js';

export default function Monitoring() { return <ProjectGate>{(p) => <Inner project={p} />}</ProjectGate>; }

export const ChartTheme = { grid: '#1a3560', axis: '#6b7ca3', tip: { background: '#081528', border: '1px solid #27487d', borderRadius: 8, fontSize: 12 } };

function Inner({ project }) {
  const m = useAsync(() => get(`/projects/${project.id}/monitoring`), [project.id], { pollMs: 10000 });
  const me = useAsync(() => get('/monitoring/me'), []);
  if (m.loading) return <Loading />;
  if (m.error) return <ErrorState error={m.error} retry={m.reload} />;
  const d = m.data;
  const withStats = d.containers.filter((c) => c.stats);
  return (
    <>
      <PageHeader title="Monitoring" description="Figures come from Docker and health checks for the selected project. Metrics refresh about every 20 seconds; stopped or stale containers show no data instead of a made-up value." />
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Applications running" value={d.deployments.running} hint={`${d.deployments.stopped} stopped · ${d.deployments.failed} failed`} tone={d.deployments.failed ? 'bad' : undefined} />
        <Stat label="Compute running" value={d.compute.running} hint={`${d.compute.stopped} stopped · ${d.compute.failed} failed`} />
        <Stat label="CPU (running containers)" value={withStats.length ? pct(d.cpuPercentTotal) : '-'} hint={withStats.length ? `${withStats.length} reporting` : 'no live data'} />
        <Stat label="Memory (running containers)" value={withStats.length ? bytes(d.memoryBytesTotal) : '-'} hint={`${d.databases} database(s) · ${bytes(d.storageBytes)} stored`} />
      </div>
      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        <Card title="CPU by container (%)">
          {withStats.length ? <div className="h-56"><ResponsiveContainer><BarChart data={withStats.map((c) => ({ name: c.name, cpu: c.stats.cpuPercent }))}><CartesianGrid stroke={ChartTheme.grid} vertical={false} /><XAxis dataKey="name" stroke={ChartTheme.axis} fontSize={11} /><YAxis stroke={ChartTheme.axis} fontSize={11} /><Tooltip contentStyle={ChartTheme.tip} /><Bar dataKey="cpu" fill="#34d6ee" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></div> : <EmptyState title="No running containers reporting" text="Start an application or instance to see live usage." />}
        </Card>
        <Card title="Memory by container (MB)">
          {withStats.length ? <div className="h-56"><ResponsiveContainer><BarChart data={withStats.map((c) => ({ name: c.name, mb: Math.round(c.stats.memUsageBytes / 1048576) }))}><CartesianGrid stroke={ChartTheme.grid} vertical={false} /><XAxis dataKey="name" stroke={ChartTheme.axis} fontSize={11} /><YAxis stroke={ChartTheme.axis} fontSize={11} /><Tooltip contentStyle={ChartTheme.tip} /><Bar dataKey="mb" fill="#2f7bff" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></div> : <EmptyState title="No running containers reporting" />}
        </Card>
      </div>
      <Card title="Container health" pad={false} className="mb-6">
        <Table rows={d.containers} rowKey={(c) => c.kind + c.id} empty={<EmptyState title="No containers in this project" />}
          columns={[{ label: 'Name', key: 'name' }, { label: 'Type', key: 'kind' }, { label: 'Status', render: (c) => <StatusBadge status={c.status} /> }, { label: 'Availability', render: (c) => (c.kind === 'deployment' && c.status === 'running' ? (c.health ? <StatusBadge status={c.health.ok ? 'up' : 'down'} /> : '-') : '-') }, { label: 'CPU', render: (c) => (c.stats ? pct(c.stats.cpuPercent) : '-') }, { label: 'Memory', render: (c) => (c.stats ? bytes(c.stats.memUsageBytes) : '-') }, { label: 'Last sample', render: (c) => (c.stats ? when(c.statsAt) : '-') }]} />
      </Card>
      <Card title="Workspace storage over time">
        {me.data && me.data.storageHistory.length > 1 ? <div className="h-56"><ResponsiveContainer><AreaChart data={me.data.storageHistory.map((h) => ({ t: new Date(h.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), mb: +(h.bytes / 1048576).toFixed(2) }))}><CartesianGrid stroke={ChartTheme.grid} vertical={false} /><XAxis dataKey="t" stroke={ChartTheme.axis} fontSize={11} /><YAxis stroke={ChartTheme.axis} fontSize={11} unit=" MB" /><Tooltip contentStyle={ChartTheme.tip} /><Area dataKey="mb" stroke="#34d6ee" fill="#34d6ee22" /></AreaChart></ResponsiveContainer></div> : <EmptyState title="History is still being collected" text="The worker records a storage snapshot every 5 minutes. Check back shortly." />}
      </Card>
    </>
  );
}
