import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api } from './api.js';

const Ctx = createContext(null);
const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* storage unavailable */ } };

/** App-wide state: signed-in user, catalog, current project, toasts. */
export function AppProvider({ children }) {
  const [user, setUser] = useState(undefined);
  const [catalog, setCatalog] = useState(null);
  const [projectId, setProjectIdState] = useState(read('cs.project'));
  const [project, setProject] = useState(null);
  const [toasts, setToasts] = useState([]);

  const toast = useCallback((message, kind = 'info') => {
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t.slice(-2), { id, message, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 7000 : 3000);
  }, []);

  useEffect(() => {
    api.get('/auth/me').then((r) => setUser(r.user)).catch(() => setUser(null));
    const onUnauth = () => setUser(null);
    window.addEventListener('cs:unauthorized', onUnauth);
    return () => window.removeEventListener('cs:unauthorized', onUnauth);
  }, []);

  useEffect(() => { if (user) api.get('/catalog').then(setCatalog).catch(() => {}); }, [user]);

  const setProjectId = useCallback((id) => { write('cs.project', id); setProjectIdState(id); }, []);

  const refreshProject = useCallback(async () => {
    if (!projectId || !user) { setProject(null); return; }
    try { setProject(await api.get(`/projects/${projectId}`)); } catch { setProject(null); setProjectId(null); }
  }, [projectId, user, setProjectId]);
  useEffect(() => { refreshProject(); }, [refreshProject]);

  const value = useMemo(() => ({ user, setUser, catalog, projectId, setProjectId, project, refreshProject, toast, toasts }), [user, catalog, projectId, setProjectId, project, refreshProject, toast, toasts]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useApp = () => useContext(Ctx);

/** Small data-fetching hook with reload. */
export function useLoad(fn, deps) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const load = useCallback(async () => {
    setState((s) => ({ ...s, loading: true }));
    try { setState({ data: await fn(), error: null, loading: false }); } catch (error) { setState({ data: null, error, loading: false }); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => { load(); }, [load]);
  return { ...state, reload: load, setData: (d) => setState((s) => ({ ...s, data: typeof d === 'function' ? d(s.data) : d })) };
}
