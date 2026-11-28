import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { steps, makeMe } from "./testUtils";
import { useMe } from "./useMe";

function setVisibility(state: "visible" | "hidden") {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => state,
  });
  document.dispatchEvent(new Event("visibilitychange"));
}

async function tick(ms: number) {
  for (let left = ms; left > 0; left -= 3000) await act(() => vi.advanceTimersByTimeAsync(Math.min(3000, left)));
}

describe("useMe", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    setVisibility("visible");
  });
  afterEach(() => vi.useRealTimers());

  const pending = () => makeMe({ steps: steps({ terms: "done", details: "review" }) });

  it("loads once and does not poll when polling is off", async () => {
    const api = { me: vi.fn().mockResolvedValue(pending()) };
    const { result } = renderHook(() => useMe(api, { poll: false }));
    await act(() => vi.advanceTimersByTimeAsync(10000));
    expect(api.me).toHaveBeenCalledTimes(1);
    expect(result.current.me?.seller.display_name).toBe("Shop");
  });

  it("polls every 3 seconds", async () => {
    const api = { me: vi.fn().mockResolvedValue(pending()) };
    renderHook(() => useMe(api, { poll: true }));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(api.me).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(api.me).toHaveBeenCalledTimes(2);
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(api.me).toHaveBeenCalledTimes(3);
  });

  it("stops after 60 seconds", async () => {
    const api = { me: vi.fn().mockResolvedValue(pending()) };
    renderHook(() => useMe(api, { poll: true }));
    await act(() => vi.advanceTimersByTimeAsync(60000));
    const calls = api.me.mock.calls.length;
    await act(() => vi.advanceTimersByTimeAsync(30000));
    expect(api.me).toHaveBeenCalledTimes(calls);
    expect(calls).toBeGreaterThanOrEqual(20);
    expect(calls).toBeLessThanOrEqual(22);
  });

  it("stops when ready", async () => {
    const api = {
      me: vi
        .fn()
        .mockResolvedValueOnce(pending())
        .mockResolvedValue(makeMe({ ready: true, steps: steps({ terms: "done" }) })),
    };
    renderHook(() => useMe(api, { poll: true }));
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(api.me).toHaveBeenCalledTimes(2);
    await act(() => vi.advanceTimersByTimeAsync(9000));
    expect(api.me).toHaveBeenCalledTimes(2);
  });

  it("stops when a step becomes todo, once the 15 s warm-up is over", async () => {
    const api = {
      me: vi
        .fn()
        .mockResolvedValueOnce(pending())
        .mockResolvedValue(makeMe({ steps: steps({ documents: "todo" }) })),
    };
    renderHook(() => useMe(api, { poll: true }));
    await tick(16000); // one render per 3 s, so state changes reach the hook as they would in a browser
    const calls = api.me.mock.calls.length;
    expect(calls).toBeGreaterThanOrEqual(5); // kept polling through the warm-up despite the todo step
    await tick(30000);
    expect(api.me).toHaveBeenCalledTimes(calls);
  });

  it("never has two requests in flight", async () => {
    const api = { me: vi.fn().mockReturnValue(new Promise(() => {})) };
    renderHook(() => useMe(api, { poll: true }));
    await act(() => vi.advanceTimersByTimeAsync(20000));
    expect(api.me).toHaveBeenCalledTimes(2); // the first load plus one poll that never settles
  });

  it("ignores a response older than the one already applied", async () => {
    let resolveFirst: (m: ReturnType<typeof makeMe>) => void = () => {};
    const api = {
      me: vi
        .fn()
        .mockReturnValueOnce(new Promise((r) => (resolveFirst = r)))
        .mockResolvedValue(makeMe({ ready: true, steps: steps({ terms: "done" }) })),
    };
    const { result } = renderHook(() => useMe(api, { poll: true }));
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(result.current.me?.ready).toBe(true);
    await act(async () => resolveFirst(pending()));
    expect(result.current.me?.ready).toBe(true);
  });

  it("pauses while the tab is hidden", async () => {
    const api = { me: vi.fn().mockResolvedValue(pending()) };
    renderHook(() => useMe(api, { poll: true }));
    await act(() => vi.advanceTimersByTimeAsync(0));
    act(() => setVisibility("hidden"));
    await act(() => vi.advanceTimersByTimeAsync(9000));
    expect(api.me).toHaveBeenCalledTimes(1);
    act(() => setVisibility("visible"));
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(api.me.mock.calls.length).toBeGreaterThan(1);
  });

  it("reports polling until the 60 s cap ends it", async () => {
    const api = { me: vi.fn().mockResolvedValue(pending()) };
    const { result } = renderHook(() => useMe(api, { poll: true }));
    expect(result.current.polling).toBe(true);
    await tick(57000);
    expect(result.current.polling).toBe(true);
    await tick(9000);
    expect(result.current.polling).toBe(false);
  });

  it("is not polling when polling is off", () => {
    const api = { me: vi.fn().mockResolvedValue(pending()) };
    const { result } = renderHook(() => useMe(api, { poll: false }));
    expect(result.current.polling).toBe(false);
  });

  it("checkAgain refreshes now and polls again with a fresh 60 s cap", async () => {
    const api = { me: vi.fn().mockResolvedValue(pending()) };
    const { result } = renderHook(() => useMe(api, { poll: true }));
    await tick(66000);
    expect(result.current.polling).toBe(false);
    const before = api.me.mock.calls.length;
    await act(() => result.current.checkAgain());
    expect(api.me).toHaveBeenCalledTimes(before + 1);
    expect(result.current.polling).toBe(true);
    await tick(30000);
    expect(api.me.mock.calls.length).toBeGreaterThanOrEqual(before + 10);
    expect(result.current.polling).toBe(true);
    await tick(36000);
    expect(result.current.polling).toBe(false);
    const after = api.me.mock.calls.length;
    await tick(30000);
    expect(api.me).toHaveBeenCalledTimes(after);
  });

  it("checkAgain restarts the warm-up, so a lagging todo step does not end polling at once", async () => {
    const todo = makeMe({ steps: steps({ documents: "todo" }) });
    const api = { me: vi.fn().mockResolvedValue(todo) };
    const { result } = renderHook(() => useMe(api, { poll: true }));
    await tick(20000);
    expect(result.current.polling).toBe(false); // the todo step ended it after the warm-up
    const before = api.me.mock.calls.length;
    await act(() => result.current.checkAgain());
    await tick(12000);
    expect(api.me.mock.calls.length).toBeGreaterThanOrEqual(before + 4);
    expect(result.current.polling).toBe(true);
  });

  it("refreshes once when the tab becomes visible again after polling ended", async () => {
    const api = { me: vi.fn().mockResolvedValue(pending()) };
    const { result } = renderHook(() => useMe(api, { poll: true }));
    await act(() => vi.advanceTimersByTimeAsync(0));
    act(() => setVisibility("hidden"));
    await tick(66000);
    expect(result.current.polling).toBe(false);
    expect(api.me).toHaveBeenCalledTimes(1); // nothing fetched while hidden
    act(() => setVisibility("visible"));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(api.me).toHaveBeenCalledTimes(2);
    await tick(30000);
    expect(api.me).toHaveBeenCalledTimes(2); // one refresh, not a new round of polling
  });

  it("exposes load errors and refresh", async () => {
    const api = {
      me: vi.fn().mockRejectedValueOnce(new Error("boom")).mockResolvedValue(pending()),
    };
    const { result } = renderHook(() => useMe(api, { poll: false }));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(result.current.error).toBe("boom");
    await act(() => result.current.refresh());
    expect(result.current.me).not.toBeNull();
    expect(result.current.error).toBeNull();
  });
});
