import { useCallback, useEffect, useRef, useState } from 'react';

// Loads data, exposes loading/error and reload; optional polling keeps live pages (deployments, compute) fresh.
export function useAsync(fn, deps = [], { pollMs = 0 } = {}) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const fnRef = useRef(fn); fnRef.current = fn;
  const run = useCallback(async (silent) => {
    if (!silent) setState((s) => ({ ...s, loading: true }));
    try { const data = await fnRef.current(); setState({ data, error: null, loading: false }); }
    catch (error) { setState((s) => ({ data: silent ? s.data : null, error, loading: false })); }
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { run(false); }, deps);
  useEffect(() => {
    if (!pollMs) return undefined;
    const t = setInterval(() => { if (!document.hidden) run(true); }, pollMs);
    return () => clearInterval(t);
  }, [pollMs, run]);
  return { ...state, reload: () => run(false), refresh: () => run(true) };
}

export function useAction(toast) {
  const [busy, setBusy] = useState(false);
  const exec = async (fn, successMsg) => {
    setBusy(true);
    try { const r = await fn(); if (successMsg) toast.success(successMsg); return r; }
    catch (e) { toast.error(e); return undefined; }
    finally { setBusy(false); }
  };
  return [busy, exec];
}
