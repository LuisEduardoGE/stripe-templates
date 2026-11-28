import { useCallback, useEffect, useRef, useState } from "react";
import type { Api } from "./api";
import type { Me } from "./types";

export const POLL_INTERVAL_MS = 3000;
export const POLL_LIMIT_MS = 60000;
export const WARM_UP_MS = 15000;

/** Polling ends once the seller is ready or a step needs them. Right after a submit Stripe can still list what was just sent, so a todo step only counts after the warm-up. */
function settled(me: Me, warm: boolean): boolean {
  return me.ready || (!warm && me.steps.some((s) => s.state === "todo"));
}

/**
 * Loads `/api/me`. With `poll`, refetches every 3 s while the tab is visible, for at most 60 s. Requests
 * never overlap (the next one is scheduled after the previous settles) and a response older than one
 * already applied is dropped. Polling stops when the account is ready or a step needs the seller, but
 * a todo step is ignored for the first 15 s: Stripe's requirements lag a fresh update by about 10 s.
 * `polling` says whether that loop is still running; `checkAgain()` refreshes now and starts a new
 * round (fresh 60 s cap and warm-up). Once polling has ended, the tab becoming visible again refreshes
 * once, so a seller coming back never looks at a status from before they left.
 *
 * `api` must be stable across renders (create it once or `useMemo` it): the hook refetches when it changes.
 */
export function useMe(api: Pick<Api, "me">, { poll }: { poll: boolean }) {
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);
  const live = useRef(true);
  const latest = useRef<Me | null>(null);
  const issued = useRef(0);
  const applied = useRef(0);
  const [polling, setPolling] = useState(poll);
  const [round, setRound] = useState(0);

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const refresh = useCallback(async (): Promise<Me | null> => {
    const id = ++issued.current;
    try {
      const next = await api.me();
      if (live.current && id > applied.current) {
        applied.current = id;
        latest.current = next;
        setMe(next);
        setError(null);
      }
      return latest.current;
    } catch (e) {
      if (live.current && id > applied.current)
        setError(e instanceof Error ? e.message : "Could not load your account");
      return latest.current;
    }
  }, [api]);

  useEffect(() => {
    // The first load runs after mount; its setState happens in the promise callback, not in this body.
    void Promise.resolve().then(refresh);
  }, [refresh]);

  useEffect(() => {
    if (!poll) return;
    const start = Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const end = () => {
      if (!stopped) setPolling(false);
    };

    const schedule = () => {
      timer = setTimeout(async () => {
        const elapsed = Date.now() - start;
        if (elapsed > POLL_LIMIT_MS) return end();
        if (document.visibilityState === "visible") await refresh();
        if (stopped) return;
        const current = latest.current;
        if (current && settled(current, Date.now() - start < WARM_UP_MS)) return end();
        schedule();
      }, POLL_INTERVAL_MS);
    };
    schedule();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [poll, refresh, round]);

  useEffect(() => {
    if (!poll || polling) return;
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [poll, polling, refresh]);

  const checkAgain = useCallback(() => {
    if (poll) {
      setPolling(true);
      setRound((r) => r + 1);
    }
    return refresh();
  }, [poll, refresh]);

  return { me, error, refresh, polling, checkAgain };
}
