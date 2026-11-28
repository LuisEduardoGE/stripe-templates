import { useCallback, useEffect, useRef, useState } from "react";
import type { Api } from "./api";
import type { Me } from "./types";

export const POLL_INTERVAL_MS = 3000;
export const POLL_LIMIT_MS = 60000;

/** Polling only makes sense while Stripe is working: it ends once the seller is ready or has a step to do. */
function settled(me: Me): boolean {
  return me.ready || me.steps.some((s) => s.state === "todo");
}

/**
 * Loads `/api/me`. With `poll`, refetches every 3 s while the tab is visible, for at most 60 s, and
 * stops as soon as the account is ready or a step needs the seller.
 */
export function useMe(api: Pick<Api, "me">, { poll }: { poll: boolean }) {
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);
  const live = useRef(true);

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const refresh = useCallback(async (): Promise<Me | null> => {
    try {
      const next = await api.me();
      if (live.current) {
        setMe(next);
        setError(null);
      }
      return next;
    } catch (e) {
      if (live.current) setError(e instanceof Error ? e.message : "Could not load your account");
      return null;
    }
  }, [api]);

  useEffect(() => {
    // The first load runs after mount; its setState happens in the promise callback, not in this body.
    void Promise.resolve().then(refresh);
  }, [refresh]);

  const polling = poll && !(me && settled(me));
  useEffect(() => {
    if (!polling) return;
    let elapsed = 0;
    const timer = setInterval(() => {
      elapsed += POLL_INTERVAL_MS;
      if (elapsed > POLL_LIMIT_MS) {
        clearInterval(timer);
        return;
      }
      if (document.visibilityState === "visible") void refresh();
    }, POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [polling, refresh]);

  return { me, error, refresh };
}
