import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Hook fetch sederhana: loading / error / data + retry.
 * fn harus stabil (pakai useCallback di pemanggil) atau berubah lewat deps.
 */
export function useApi(fn, deps = [], { initial = null } = {}) {
  const [state, setState] = useState(() => ({ data: initial, loading: !initial, error: null }));
  const [nonce, setNonce] = useState(0);
  const fnRef = useRef(fn);
  fnRef.current = fn;

  useEffect(() => {
    let alive = true;
    setState({ data: initial, loading: !initial, error: null });
    fnRef.current()
      .then((data) => { if (alive) setState({ data, loading: false, error: null }); })
      .catch((error) => {
        if (alive) setState((s) => ({ data: s.data, loading: false, error: s.data ? null : error }));
      });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, nonce]);

  const retry = useCallback(() => setNonce((n) => n + 1), []);
  return { ...state, retry };
}

export function useDebouncedValue(value, delay = 450) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return debounced;
}

export function useReducedMotion() {
  const [reduced, setReduced] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e) => setReduced(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return reduced;
}
