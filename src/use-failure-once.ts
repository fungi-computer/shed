import { useEffect, useRef, useSyncExternalStore } from "react";
import {
  clearComputerUnreachable,
  computerStateGeneration,
  failureOnScreen,
  reportCatchFailure,
  subscribeFailureOnScreen,
} from "./failure.js";

/** Whether the surface registered under `key` says its failure in place right now. */
export function useFailureOnScreen(key: string): boolean {
  return useSyncExternalStore(subscribeFailureOnScreen, () =>
    failureOnScreen(key),
  );
}

/**
 * Report a polled read's failure once per streak. A read that fails every few
 * seconds says so on its first failure only; the streak ends when a read
 * succeeds, or when `scope` (the selected Computer) changes. Callers that show
 * the same failure in place tell `setFailureOnScreen` under the same `key`.
 * A manual Retry begins a new streak after that read settles.
 */
export function useReportFailureOnce(
  key: string,
  message: string,
  read: Readonly<{
    isError: boolean;
    isSuccess: boolean;
    error: unknown;
    isFetching?: boolean;
    errorUpdatedAt?: number;
  }>,
  scope: string | null,
  retry?: () => void,
): void {
  const reportedFor = useRef<{ scope: string | null } | null>(null);
  // A new generation (access was granted) ends every streak.
  const generation = useSyncExternalStore(
    subscribeFailureOnScreen,
    computerStateGeneration,
  );
  const lastGeneration = useRef(generation);
  // The error a read held when access was granted: stale, never re-reported.
  const stale = useRef<unknown>(undefined);
  const { isError, isSuccess, error, isFetching, errorUpdatedAt } = read;
  useEffect(() => {
    const reported = reportedFor.current;
    if (lastGeneration.current !== generation) {
      lastGeneration.current = generation;
      reportedFor.current = null;
      stale.current = isError ? error : undefined;
    } else if (reported !== null && reported.scope !== scope) {
      reportedFor.current = null;
      clearComputerUnreachable(key);
    }
    if (isFetching) return;
    if (!isError) {
      if (isSuccess) {
        // Retry resets the streak before settling; its shared state still ends.
        reportedFor.current = null;
        clearComputerUnreachable(key);
      }
      return;
    }
    if (reportedFor.current !== null) return;
    if (stale.current !== undefined && stale.current === error) return;
    reportedFor.current = { scope };
    reportCatchFailure(
      message,
      error,
      key,
      retry
        ? () => {
            reportedFor.current = null;
            retry();
          }
        : undefined,
    );
  }, [
    key,
    message,
    isError,
    isSuccess,
    error,
    isFetching,
    errorUpdatedAt,
    scope,
    generation,
    retry,
  ]);
  useEffect(
    () => () => {
      clearComputerUnreachable(key);
    },
    [key],
  );
}
