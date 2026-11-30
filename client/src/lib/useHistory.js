import { useCallback, useRef, useState } from 'react';

/** Undo/redo history around a document. Rapid edits to the same field coalesce into one step. */
export function useHistory(initial) {
  const [state, setState] = useState({ past: [], present: initial, future: [] });
  const last = useRef({ key: null, at: 0 });
  const commit = useCallback((next, coalesceKey) => {
    setState((s) => {
      const value = typeof next === 'function' ? next(s.present) : next;
      if (value === s.present) return s;
      const nowMs = Date.now();
      const merge = coalesceKey && last.current.key === coalesceKey && nowMs - last.current.at < 800;
      last.current = { key: coalesceKey, at: nowMs };
      return { past: merge ? s.past : [...s.past.slice(-99), s.present], present: value, future: [] };
    });
  }, []);
  const undo = useCallback(() => setState((s) => (s.past.length ? { past: s.past.slice(0, -1), present: s.past[s.past.length - 1], future: [s.present, ...s.future] } : s)), []);
  const redo = useCallback(() => setState((s) => (s.future.length ? { past: [...s.past, s.present], present: s.future[0], future: s.future.slice(1) } : s)), []);
  const reset = useCallback((v) => setState({ past: [], present: v, future: [] }), []);
  return { doc: state.present, commit, undo, redo, reset, canUndo: state.past.length > 0, canRedo: state.future.length > 0 };
}

