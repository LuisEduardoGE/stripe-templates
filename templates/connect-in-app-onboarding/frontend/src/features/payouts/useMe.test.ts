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
    expect(calls).toBeLessThanOrEqual(22);
  });

  it("stops when ready", async () => {
    const api = {
      me: vi
        .fn()
        .mockResolvedValueOnce(pending())
        .mockResolvedValue(makeMe({ ready: true })),
    };
    renderHook(() => useMe(api, { poll: true }));
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(api.me).toHaveBeenCalledTimes(2);
    await act(() => vi.advanceTimersByTimeAsync(9000));
    expect(api.me).toHaveBeenCalledTimes(2);
  });

  it("stops when a step becomes todo", async () => {
    const api = {
      me: vi
        .fn()
        .mockResolvedValueOnce(pending())
        .mockResolvedValue(makeMe({ steps: steps({ documents: "todo" }) })),
    };
    renderHook(() => useMe(api, { poll: true }));
    await act(() => vi.advanceTimersByTimeAsync(3000));
    await act(() => vi.advanceTimersByTimeAsync(9000));
    expect(api.me).toHaveBeenCalledTimes(2);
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
