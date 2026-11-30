import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { get } from '../services/api.js';
import { useAuth } from './AuthContext.jsx';

const Ctx = createContext(null);
export const useProject = () => useContext(Ctx);

export function ProjectProvider({ children }) {
  const { user } = useAuth();
  const [projects, setProjects] = useState([]);
  const [currentId, setCurrentId] = useState(() => localStorage.getItem('uc.project') || '');
  const [loading, setLoading] = useState(false);

  const reload = useCallback(async () => {
    if (!user) { setProjects([]); return; }
    setLoading(true);
    try {
      const list = await get('/projects');
      setProjects(list);
      setCurrentId((cur) => (list.some((p) => p.id === cur) ? cur : list[0]?.id || ''));
    } finally { setLoading(false); }
  }, [user]);

  useEffect(() => { reload(); }, [reload]);
  useEffect(() => { if (currentId) localStorage.setItem('uc.project', currentId); }, [currentId]);

  const project = projects.find((p) => p.id === currentId) || null;
  const canManage = project ? ['owner', 'project_admin'].includes(project.role) : false;
  return <Ctx.Provider value={{ projects, project, projectId: currentId, setProjectId: setCurrentId, reload, loading, canManage }}>{children}</Ctx.Provider>;
}
