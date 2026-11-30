import { Outlet } from 'react-router-dom';
import { LayoutDashboard, Users, Building2, FolderKanban, HardDrive, Rocket, Server, Database, Activity, ScrollText, SlidersHorizontal } from 'lucide-react';
import { Shell } from './AppLayout.jsx';

export const ADMIN_NAV = [
  ['/admin', 'Dashboard', LayoutDashboard], ['/admin/users', 'Users', Users], ['/admin/tenants', 'Tenants', Building2], ['/admin/projects', 'Projects', FolderKanban],
  ['/admin/storage', 'Storage', HardDrive], ['/admin/deployments', 'Deployments', Rocket], ['/admin/compute', 'Compute Resources', Server], ['/admin/databases', 'Databases', Database],
  ['/admin/monitoring', 'Monitoring', Activity], ['/admin/audit-logs', 'Audit Logs', ScrollText], ['/admin/settings', 'System Settings', SlidersHorizontal],
];
export default function AdminLayout() { return <Shell nav={ADMIN_NAV} title="Administration"><Outlet /></Shell>; }
