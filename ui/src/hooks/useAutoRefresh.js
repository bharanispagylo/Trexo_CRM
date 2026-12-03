import { useEffect, useRef } from 'react';

/**
 * Automatically refreshes a tab silently:
 * 1) when an inactive tab becomes active after any matching mutation (`crmDataChanged`),
 * 2) immediately (debounced) when a matching mutation occurs while already on the active tab,
 * 3) when returning focus to the browser tab after >30s so external/teammate edits appear too.
 */
export function useAutoRefresh(refreshFn, isActive = true, watchPrefixes = null) {
  const dirtyRef = useRef(false);
  const isActiveRef = useRef(isActive);
  const refreshRef = useRef(refreshFn);
  const prefixesRef = useRef(watchPrefixes);
  const lastRefreshAtRef = useRef(Date.now());
  const timerRef = useRef(null);

  isActiveRef.current = isActive;
  refreshRef.current = refreshFn;
  prefixesRef.current = watchPrefixes;

  useEffect(() => {
    const triggerSilentRefresh = () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        lastRefreshAtRef.current = Date.now();
        refreshRef.current?.(true);
      }, 60);
    };

    const handleDataChanged = (e) => {
      const route = e?.detail?.route || '';
      const prefixes = prefixesRef.current;
      if (Array.isArray(prefixes) && prefixes.length > 0) {
        if (!prefixes.some((p) => route.startsWith(p))) return;
      }

      if (isActiveRef.current) {
        triggerSilentRefresh();
      } else {
        dirtyRef.current = true;
      }
    };

    const handleVisibilityOrFocus = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (!isActiveRef.current) return;
      if (dirtyRef.current || Date.now() - lastRefreshAtRef.current >= 30000) {
        dirtyRef.current = false;
        triggerSilentRefresh();
      }
    };

    window.addEventListener('crmDataChanged', handleDataChanged);
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      window.removeEventListener('crmDataChanged', handleDataChanged);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, []);

  useEffect(() => {
    if (isActive && dirtyRef.current) {
      dirtyRef.current = false;
      lastRefreshAtRef.current = Date.now();
      refreshRef.current?.(true);
    }
  }, [isActive]);
}
