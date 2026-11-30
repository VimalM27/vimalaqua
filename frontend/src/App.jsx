import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './context/AuthContext.jsx';
import { Loading } from './components/ui.jsx';
import AppLayout from './layouts/AppLayout.jsx';
import AdminLayout from './layouts/AdminLayout.jsx';
import Landing from './pages/Landing.jsx';
import { Login, Register } from './pages/AuthPages.jsx';
import Overview from './pages/Overview.jsx';
import Storage from './pages/Storage.jsx';
import BucketDetail from './pages/BucketDetail.jsx';
import Compute from './pages/Compute.jsx';
import Deployments from './pages/Deployments.jsx';
import DeploymentDetail from './pages/DeploymentDetail.jsx';
import Databases from './pages/Databases.jsx';
import Networking from './pages/Networking.jsx';
import Monitoring from './pages/Monitoring.jsx';
import Security from './pages/Security.jsx';
import Projects from './pages/Projects.jsx';
import Settings from './pages/Settings.jsx';
import { AdminDashboard, AdminUsers, AdminTenants, AdminProjects, AdminStorage, AdminDeployments, AdminCompute, AdminDatabases, AdminMonitoring, AdminAudit, AdminSettings } from './pages/admin/AdminPages.jsx';

function Protected({ admin, children }) {
  const { user, loading, isAdmin } = useAuth();
  const loc = useLocation();
  if (loading) return <Loading label="Restoring your session" />;
  if (!user) return <Navigate to="/login" state={{ from: loc.pathname }} replace />;
  if (admin && !isAdmin) return <Navigate to="/app" replace />;
  return children;
}
function Guest({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <Loading />;
  return user ? <Navigate to="/app" replace /> : children;
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/login" element={<Guest><Login /></Guest>} />
      <Route path="/register" element={<Guest><Register /></Guest>} />
      <Route path="/app" element={<Protected><AppLayout /></Protected>}>
        <Route index element={<Overview />} />
        <Route path="storage" element={<Storage />} />
        <Route path="storage/:bucketId" element={<BucketDetail />} />
        <Route path="compute" element={<Compute />} />
        <Route path="deployments" element={<Deployments />} />
        <Route path="deployments/:id" element={<DeploymentDetail />} />
        <Route path="databases" element={<Databases />} />
        <Route path="networking" element={<Networking />} />
        <Route path="monitoring" element={<Monitoring />} />
        <Route path="security" element={<Security />} />
        <Route path="projects" element={<Projects />} />
        <Route path="settings" element={<Settings />} />
      </Route>
      <Route path="/admin" element={<Protected admin><AdminLayout /></Protected>}>
        <Route index element={<AdminDashboard />} />
        <Route path="users" element={<AdminUsers />} />
        <Route path="tenants" element={<AdminTenants />} />
        <Route path="projects" element={<AdminProjects />} />
        <Route path="storage" element={<AdminStorage />} />
        <Route path="deployments" element={<AdminDeployments />} />
        <Route path="compute" element={<AdminCompute />} />
        <Route path="databases" element={<AdminDatabases />} />
        <Route path="monitoring" element={<AdminMonitoring />} />
        <Route path="audit-logs" element={<AdminAudit />} />
        <Route path="settings" element={<AdminSettings />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
