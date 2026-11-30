import { useState } from 'react';
import { useToast } from '../context/ToastContext.jsx';
import { useAsync, useAction } from '../hooks/useAsync.js';
import { get, del } from '../services/api.js';
import { PageHeader, Card, Table, Loading, ErrorState, EmptyState, Confirm } from '../components/ui.jsx';
import { when } from '../services/format.js';

export default function Security() {
  const toast = useToast();
  const sessions = useAsync(() => get('/auth/sessions'), []);
  const logs = useAsync(() => get('/security/audit-logs?limit=100'), []);
  const [busy, run] = useAction(toast); const [target, setTarget] = useState(null);
  return (
    <>
      <PageHeader title="Security" description="Review where you are signed in and what has happened in your account and workspace." />
      <Card title="Active sessions" pad={false} className="mb-6">
        {sessions.loading ? <Loading /> : sessions.error ? <ErrorState error={sessions.error} retry={sessions.reload} /> : (
          <Table rows={sessions.data} empty={<EmptyState title="No active sessions" />} columns={[
            { label: 'Device', render: (s) => <span className="text-xs">{(s.user_agent || 'Unknown').slice(0, 70)}</span> }, { label: 'IP address', key: 'ip' }, { label: 'Signed in', render: (s) => when(s.created_at) }, { label: 'Expires', render: (s) => when(s.expires_at) },
            { label: '', render: (s) => (s.current ? <span className="text-xs text-tide-400">This device</span> : <button className="btn-danger" onClick={() => setTarget(s)}>Sign out</button>) }]} />
        )}
      </Card>
      <Card title="Audit log" pad={false}>
        {logs.loading ? <Loading /> : logs.error ? <ErrorState error={logs.error} retry={logs.reload} /> : (
          <Table rows={logs.data} empty={<EmptyState title="No activity yet" />} columns={[{ label: 'When', render: (l) => when(l.created_at) }, { label: 'Action', key: 'action', className: 'font-mono text-xs' }, { label: 'Resource', render: (l) => `${l.resource_type || ''} ${(l.resource_id || '').slice(0, 8)}` }, { label: 'IP', key: 'ip' }]} />
        )}
      </Card>
      {target && <Confirm danger title="Sign out this session?" message="That device will need to sign in again." confirmLabel="Sign out session" busy={busy} onClose={() => setTarget(null)} onConfirm={async () => { const ok = await run(() => del(`/auth/sessions/${target.id}`), 'Session signed out'); if (ok) { setTarget(null); sessions.reload(); } }} />}
    </>
  );
}
