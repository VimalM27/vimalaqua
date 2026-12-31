import { useProject } from '../context/ProjectContext.jsx';
import { Loading, EmptyState } from './ui.jsx';
import { Link } from 'react-router-dom';

// Resource pages are project-scoped: render children only when a project is selected.
export default function ProjectGate({ children }) {
  const { project, loading } = useProject();
  if (loading && !project) return <Loading label="Loading projects" />;
  if (!project) return <div className="card"><EmptyState title="No project selected" text="Create a project to start using cloud resources." action={<Link to="/projects" className="btn-primary">Go to Projects</Link>} /></div>;
  return children(project);
}
