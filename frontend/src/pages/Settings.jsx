import { useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useAction } from '../hooks/useAsync.js';
import { patch, post } from '../services/api.js';
import { PageHeader, Card, Field, Spinner } from '../components/ui.jsx';
import { useNavigate } from 'react-router-dom';

export default function Settings() {
  const { user, reload, logout } = useAuth(); const toast = useToast(); const nav = useNavigate();
  const [name, setName] = useState(user.full_name); const [pw, setPw] = useState({ currentPassword: '', newPassword: '' }); const [busy, run] = useAction(toast);
  return (
    <>
      <PageHeader title="Settings" description="Manage your profile and password." />
      <div className="grid max-w-3xl gap-6">
        <Card title="Profile">
          <form onSubmit={async (e) => { e.preventDefault(); const ok = await run(() => patch('/users/me', { fullName: name }), 'Profile updated'); if (ok) reload(); }}>
            <Field label="Email"><input className="input mt-1.5 opacity-70" value={user.email} disabled /></Field>
            <Field label="Full name"><input className="input mt-1.5" required value={name} onChange={(e) => setName(e.target.value)} /></Field>
            <button className="btn-primary" disabled={busy}>{busy && <Spinner size={14} />}Save profile</button>
          </form>
        </Card>
        <Card title="Change password">
          <form onSubmit={async (e) => { e.preventDefault(); const ok = await run(() => post('/users/me/password', pw), 'Password changed. Please sign in again.'); if (ok) { await logout().catch(() => {}); nav('/login'); } }}>
            <Field label="Current password"><input className="input mt-1.5" type="password" autoComplete="current-password" required value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} /></Field>
            <Field label="New password" hint="At least 10 characters with letters and numbers. All sessions are signed out."><input className="input mt-1.5" type="password" autoComplete="new-password" minLength={10} required value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} /></Field>
            <button className="btn-primary" disabled={busy}>Change password</button>
          </form>
        </Card>
      </div>
    </>
  );
}
