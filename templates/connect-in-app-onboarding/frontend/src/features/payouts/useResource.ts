import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "./api";

/**
 * Loads `load()` after mount and on `reload()`. A response older than one already applied is dropped.
 * `load` must be stable (wrap it in `useCallback` over a stable `api`): the hook reloads when it changes.
 */
export function useResource<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const live = useRef(true);
  const issued = useRef(0);
  const applied = useRef(0);

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const reload = useCallback(async () => {
    const id = ++issued.current;
    try {
      const next = await load();
      if (live.current && id > applied.current) {
        applied.current = id;
        setData(next);
        setError(null);
      }
    } catch (e) {
      if (live.current && id > applied.current) {
        applied.current = id;
        setError(e instanceof Error ? e : new Error("Something went wrong. Please try again."));
      }
    }
  }, [load]);

  useEffect(() => {
    void Promise.resolve().then(reload);
  }, [reload]);

  return { data, error, reload };
}

/** `/api/payouts` answers 409 until Stripe has verified the seller: a normal state, not a failure. */
export function isNotVerifiedYet(error: Error | null): boolean {
  return error instanceof ApiError && error.status === 409;
}
