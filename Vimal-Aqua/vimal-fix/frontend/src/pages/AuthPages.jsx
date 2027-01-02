import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { Wordmark } from '../components/Brand.jsx';
import { Spinner } from '../components/ui.jsx';
import { post } from '../services/api.js';

function Frame({ title, subtitle, children, footer }) {
  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
        <Link to="/" className="mb-8 flex justify-center"><Wordmark /></Link>
        <div className="card p-6">
          <h1 className="text-lg font-semibold">{title}</h1>
          <p className="mb-5 mt-1 text-sm text-ink-300">{subtitle}</p>
          {children}
        </div>
        <p className="mt-5 text-center text-sm text-ink-300">{footer}</p>
      </div>
    </div>
  );
}
const Err = ({ msg }) => (msg ? <div role="alert" className="mb-4 rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-200">{msg}</div> : null);

export function Login() {
  const { login } = useAuth(); const nav = useNavigate(); const loc = useLocation();
  const [f, setF] = useState({ email: '', password: '' }); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState('login'); const [info, setInfo] = useState(''); const [reset, setReset] = useState({ token: '', newPassword: '' });

  const submit = async (e) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try {
      if (mode === 'login') { await login(f.email, f.password); nav(loc.state?.from || '/app', { replace: true }); }
      else if (mode === 'request') { const r = await post('/auth/password-reset/request', { email: f.email }); setInfo(r.message); setMode('confirm'); }
      else { await post('/auth/password-reset/confirm', reset); setInfo('Password updated. Sign in with your new password.'); setMode('login'); }
    } catch (x) { setErr(x.details?.[0]?.message || x.message); } finally { setBusy(false); }
  };
  return (
    <Frame title={mode === 'login' ? 'Sign in' : 'Reset password'} subtitle={mode === 'login' ? 'Continue to your UnifiedCloud console.' : 'Password reset tokens are printed to the backend log until email delivery is configured.'}
      footer={<>New here? <Link className="text-signal-400 hover:underline" to="/register">Create an account</Link></>}>
      <form onSubmit={submit}>
        <Err msg={err} />
        {info && <div className="mb-4 rounded-md border border-tide-500/30 bg-tide-500/10 px-3 py-2 text-sm text-tide-300">{info}</div>}
        {mode !== 'confirm' && <div className="mb-4"><label className="label" htmlFor="email">Email</label><input id="email" className="input" type="email" autoComplete="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></div>}
        {mode === 'login' && <div className="mb-5"><label className="label" htmlFor="pw">Password</label><input id="pw" className="input" type="password" autoComplete="current-password" required value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></div>}
        {mode === 'confirm' && <><div className="mb-4"><label className="label" htmlFor="tok">Reset token</label><input id="tok" className="input font-mono" required value={reset.token} onChange={(e) => setReset({ ...reset, token: e.target.value })} /></div><div className="mb-5"><label className="label" htmlFor="np">New password</label><input id="np" className="input" type="password" minLength={10} required value={reset.newPassword} onChange={(e) => setReset({ ...reset, newPassword: e.target.value })} /></div></>}
        <button className="btn-primary w-full" disabled={busy}>{busy && <Spinner size={14} />}{mode === 'login' ? 'Sign in' : mode === 'request' ? 'Request reset token' : 'Set new password'}</button>
        <button type="button" className="mt-3 w-full text-center text-sm text-ink-300 hover:text-ink-100" onClick={() => { setErr(''); setInfo(''); setMode(mode === 'login' ? 'request' : 'login'); }}>{mode === 'login' ? 'Forgot your password?' : 'Back to sign in'}</button>
      </form>
    </Frame>
  );
}

export function Register() {
  const { register } = useAuth(); const nav = useNavigate();
  const [f, setF] = useState({ fullName: '', email: '', password: '' }); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try { await register(f.fullName, f.email, f.password); nav('/app', { replace: true }); }
    catch (x) { setErr(x.details?.map((d) => d.message).join('. ') || x.message); } finally { setBusy(false); }
  };
  return (
    <Frame title="Create your account" subtitle="You get a private workspace with a default project." footer={<>Already registered? <Link className="text-signal-400 hover:underline" to="/login">Sign in</Link></>}>
      <form onSubmit={submit}>
        <Err msg={err} />
        <div className="mb-4"><label className="label" htmlFor="n">Full name</label><input id="n" className="input" required maxLength={100} autoComplete="name" value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} /></div>
        <div className="mb-4"><label className="label" htmlFor="e">Email</label><input id="e" className="input" type="email" required autoComplete="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></div>
        <div className="mb-5"><label className="label" htmlFor="p">Password</label><input id="p" className="input" type="password" required minLength={10} autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /><p className="mt-1.5 text-xs text-ink-400">At least 10 characters, with letters and numbers.</p></div>
        <button className="btn-primary w-full" disabled={busy}>{busy && <Spinner size={14} />}Create account</button>
      </form>
    </Frame>
  );
}
