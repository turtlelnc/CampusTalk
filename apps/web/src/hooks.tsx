import { tr } from "./i18n";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { describe, GatewayError } from "./api";
export function useData<T>(
  key: string,
  version: number,
  load: (signal: AbortSignal) => Promise<T>,
) {
  const [state, set] = useState<{ key: string; data?: T; error?: string }>({
    key,
  });
  const ref = useRef(load);
  useEffect(() => {
    ref.current = load;
  });
  useEffect(() => {
    const c = new AbortController();
    set((old) => ({ key, data: old.key === key ? old.data : undefined }));
    ref.current(c.signal).then(
      (data) => {
        if (!c.signal.aborted) set({ key, data });
      },
      (e) => {
        if (!c.signal.aborted) set({ key, error: describe(e) });
      },
    );
    return () => c.abort();
  }, [key, version]);
  return state.key === key ? state : { key };
}
export function useWrite(refresh: () => void) {
  const [busy, set] = useState(false),
    [error, fail] = useState("");
  const lock = useRef(false);
  async function run(work: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    set(true);
    fail("");
    try {
      await work();
      refresh();
    } catch (e) {
      fail(describe(e));
      if (e instanceof GatewayError && e.status === 409) refresh();
    } finally {
      set(false);
      lock.current = false;
    }
  }
  return { run, busy, error, clearError: () => fail("") };
}
export function Load({
  error,
  retry,
  children,
}: {
  error?: string;
  retry: () => void;
  children?: ReactNode;
}) {
  if (error)
    return (
      <div role="alert">
        {error} <button onClick={retry}>{tr("重试")}</button>
      </div>
    );
  return children ?? <p role="status">{tr("加载中…")}</p>;
}
