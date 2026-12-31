import { Link } from 'react-router-dom';
import { HardDrive, Server, Rocket, Database, ShieldCheck, Activity } from 'lucide-react';
import { Wordmark } from '../components/Brand.jsx';
import { useAuth } from '../context/AuthContext.jsx';

const SERVICES = [
  [HardDrive, 'Storage', 'Buckets, folders, signed links and quotas on S3-compatible storage.'],
  [Server, 'Compute', 'Container workloads with CPU and memory limits you can see.'],
  [Rocket, 'Deployments', 'Upload a zip or point at GitHub. Get a build log and a live URL.'],
  [Database, 'Databases', 'Private PostgreSQL databases with rotating credentials.'],
  [Activity, 'Monitoring', 'Real container and host metrics. Nothing simulated.'],
  [ShieldCheck, 'Security', 'Tenant isolation, audit logs and hardened containers.'],
];

// The hero is the control plane itself: every service sits under one account, one dashboard.
export default function Landing() {
  const { user } = useAuth();
  return (
    <div className="min-h-screen">
      <header className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
        <Wordmark />
        <nav className="flex items-center gap-2">
          {user ? <Link to="/app" className="btn-primary">Open console</Link> : <><Link to="/login" className="btn-ghost">Sign in</Link><Link to="/register" className="btn-primary">Create account</Link></>}
        </nav>
      </header>
      <section className="mx-auto grid max-w-6xl items-center gap-10 px-5 pb-16 pt-12 lg:grid-cols-[1.1fr_1fr]">
        <div>
          <h1 className="text-4xl font-semibold leading-[1.1] tracking-tight sm:text-5xl">One platform.<br />Every cloud service.<br /><span className="text-tide-400">Unified.</span></h1>
          <p className="mt-6 max-w-lg text-lg text-ink-300">Store files, run workloads, deploy applications and manage databases from one account and one dashboard. No more switching between consoles.</p>
          <div className="mt-8 flex flex-wrap gap-3"><Link to="/register" className="btn-primary px-5 py-2.5 text-base">Create your workspace</Link><Link to="/login" className="btn-secondary px-5 py-2.5 text-base">Sign in</Link></div>
        </div>
        <div className="card relative overflow-hidden p-6" aria-label="Control plane diagram">
          <div className="mb-4 flex items-center justify-between text-xs text-ink-300"><span>Control plane</span><span className="flex items-center gap-1.5 text-tide-400"><span className="h-1.5 w-1.5 rounded-full bg-tide-400" /> one account</span></div>
          <div className="rounded-md border border-signal-500/50 bg-signal-500/10 px-4 py-3 text-sm font-medium">UnifiedCloud API · auth · tenants · quotas · audit</div>
          <div className="mx-auto h-5 w-px bg-abyss-500" />
          <div className="grid grid-cols-3 gap-2">
            {SERVICES.map(([Icon, name]) => <div key={name} className="flex flex-col items-center gap-2 rounded-md border border-abyss-500 bg-abyss-900 px-2 py-3 text-xs"><Icon size={18} className="text-tide-400" />{name}</div>)}
          </div>
          <div className="mt-4 text-xs text-ink-400">Data plane: MinIO · PostgreSQL · Docker · Traefik</div>
        </div>
      </section>
      <section className="mx-auto max-w-6xl px-5 pb-20">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {SERVICES.map(([Icon, name, text]) => (
            <div key={name} className="card p-5"><Icon size={20} className="mb-3 text-signal-400" /><h3 className="font-medium">{name}</h3><p className="mt-1.5 text-sm text-ink-300">{text}</p></div>
          ))}
        </div>
      </section>
    </div>
  );
}
