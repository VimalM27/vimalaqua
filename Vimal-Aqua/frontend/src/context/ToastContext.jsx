import { createContext, useCallback, useContext, useState } from 'react';
import { CheckCircle2, AlertCircle, X } from 'lucide-react';

const Ctx = createContext(null);
export const useToast = () => useContext(Ctx);

export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const dismiss = useCallback((id) => setItems((x) => x.filter((t) => t.id !== id)), []);
  const push = useCallback((kind, message) => {
    const id = Math.random().toString(36).slice(2);
    setItems((x) => [...x, { id, kind, message }]);
    setTimeout(() => dismiss(id), kind === 'error' ? 7000 : 4000);
  }, [dismiss]);
  const api = { success: (m) => push('success', m), error: (e) => push('error', typeof e === 'string' ? e : e.message) };
  return (
    <Ctx.Provider value={api}>
      {children}
      <div className="fixed bottom-4 right-4 z-[100] flex w-[22rem] max-w-[calc(100vw-2rem)] flex-col gap-2" role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`flex items-start gap-3 rounded-lg border px-4 py-3 text-sm shadow-xl ${t.kind === 'error' ? 'border-red-500/40 bg-abyss-900 text-red-200' : 'border-tide-500/40 bg-abyss-900 text-ink-100'}`}>
            {t.kind === 'error' ? <AlertCircle size={18} className="mt-0.5 shrink-0 text-red-400" /> : <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-tide-400" />}
            <span className="flex-1">{t.message}</span>
            <button onClick={() => dismiss(t.id)} aria-label="Dismiss" className="text-ink-400 hover:text-ink-100"><X size={16} /></button>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}
