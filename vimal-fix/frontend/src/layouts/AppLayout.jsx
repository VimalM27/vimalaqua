import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { LayoutDashboard, HardDrive, Server, Rocket, Database, Network, Activity, ShieldCheck, FolderKanban, Settings, LogOut, Menu, ShieldAlert, ChevronDown } from 'lucide-react';
import { Wordmark } from '../components/Brand.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useProject } from '../context/ProjectContext.jsx';

export const USER_NAV = [
  ['/app', 'Overview', LayoutDashboard], ['/app/storage', 'Cloud Storage', HardDrive], ['/app/compute', 'Compute', Server], ['/app/deployments', 'Deployments', Rocket],
  ['/app/databases', 'Databases', Database], ['/app/networking', 'Networking', Network], ['/app/monitoring', 'Monitoring', Activity], ['/app/security', 'Security', ShieldCheck],
  ['/app/projects', 'Projects', FolderKanban], ['/app/settings', 'Settings', Settings],
];

export function Shell({ nav, title, children, projectPicker }) {
  const [open, setOpen] = useState(false);
  const { user, logout, isAdmin } = useAuth();
  const navigate = useNavigate();
  const { projects, projectId, setProjectId } = useProject();
  return (
    <div className="flex min-h-screen">
      <aside className={`fixed inset-y-0 left-0 z-40 w-60 shrink-0 border-r border-abyss-600/70 bg-abyss-900 transition-transform lg:static lg:translate-x-0 ${open ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="flex h-14 items-center border-b border-abyss-600/70 px-5"><Wordmark /></div>
        <div className="px-3 pt-4 text-xs font-medium text-ink-400"><span className="px-2">{title}</span></div>
        <nav className="mt-2 flex flex-col gap-0.5 px-3" aria-label={title}>
          {nav.map(([to, label, Icon]) => (
            <NavLink key={to} to={to} end={to === '/app' || to === '/admin'} onClick={() => setOpen(false)} className={({ isActive }) => `flex items-center gap-3 rounded-md px-3 py-2 text-sm ${isActive ? 'bg-abyss-600 text-ink-100' : 'text-ink-300 hover:bg-abyss-700 hover:text-ink-100'}`}>
              <Icon size={17} /> {label}
            </NavLink>
          ))}
        </nav>
        {isAdmin && (
          <div className="absolute inset-x-3 bottom-4">
            <NavLink to={title === 'Administration' ? '/app' : '/admin'} className="flex items-center gap-3 rounded-md border border-abyss-500 px-3 py-2 text-sm text-ink-200 hover:bg-abyss-700">
              <ShieldAlert size={17} className="text-tide-400" /> {title === 'Administration' ? 'Back to console' : 'Admin panel'}
            </NavLink>
          </div>
        )}
      </aside>
      {open && <div className="fixed inset-0 z-30 bg-abyss-950/70 lg:hidden" onClick={() => setOpen(false)} />}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-abyss-600/70 bg-abyss-950/90 px-4 backdrop-blur">
          <button className="btn-ghost lg:hidden" aria-label="Open menu" onClick={() => setOpen(true)}><Menu size={18} /></button>
          {projectPicker && projects.length > 0 && (
            <div className="relative">
              <select aria-label="Project" value={projectId} onChange={(e) => setProjectId(e.target.value)} className="input w-auto appearance-none pr-8 font-medium">
                {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <ChevronDown size={14} className="pointer-events-none absolute right-2.5 top-3 text-ink-400" />
            </div>
          )}
          <div className="flex-1" />
          <div className="hidden text-right text-xs sm:block"><div className="font-medium text-ink-100">{user?.full_name}</div><div className="text-ink-400">{user?.email}</div></div>
          <button className="btn-ghost" onClick={async () => { await logout(); navigate('/'); }}><LogOut size={16} /> Sign out</button>
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6">{children}</main>
      </div>
    </div>
  );
}

export default function AppLayout() { return <Shell nav={USER_NAV} title="Console" projectPicker><Outlet /></Shell>; }
