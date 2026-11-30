import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { post, setAccessToken, setAuthLostHandler, refreshSession } from '../services/api.js';

const Ctx = createContext(null);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }) {
  const [state, setState] = useState({ loading: true, user: null, tenants: [] });

  const apply = (d) => setState({ loading: false, user: d ? d.user : null, tenants: d ? d.tenants || [] : [] });
  const clear = useCallback(() => { setAccessToken(null); setState({ loading: false, user: null, tenants: [] }); }, []);

  useEffect(() => {
    setAuthLostHandler(clear);
    refreshSession().then(apply).catch(clear);
  }, [clear]);

  const login = async (email, password) => { const d = await post('/auth/login', { email, password }); setAccessToken(d.accessToken); apply(d); return d; };
  const register = async (fullName, email, password) => {
    const d = await post('/auth/register', { fullName, email, password });
    setAccessToken(d.accessToken);
    const me = await refreshSession().catch(() => null);
    apply(me || { user: d.user, tenants: [{ id: d.tenant.id, name: d.tenant.name, role: 'owner' }] });
    return d;
  };
  const logout = async () => { try { await post('/auth/logout'); } finally { clear(); } };

  return <Ctx.Provider value={{ ...state, login, register, logout, isAdmin: state.user?.role === 'super_admin', reload: () => refreshSession().then(apply) }}>{children}</Ctx.Provider>;
}
