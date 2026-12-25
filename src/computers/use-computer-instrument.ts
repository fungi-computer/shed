import { AppError } from "@fungi.computer/agar";
import { toast } from "@fungi.computer/caps/components/toaster";
import { useEffect, useState } from "react";
import {
  type ComputerInstrumentSnapshot,
  computerInstrumentControl,
  computerInstrumentRead,
  readComputerInstrument,
  setInstrumentInternetAccess,
  startInstrumentComputer,
  stopInstrumentComputer,
  readComputerUsage,
} from "@fungi.computer/agar/computer";
import {
  capabilityQuery,
  queryKeys,
  type QueryApp,
} from "@fungi.computer/agar/query";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  clearComputerUnreachable,
  reportCatchFailure,
  reportCaughtError,
  startFailureReason,
} from "../failure.js";
import { useReportFailureOnce } from "../use-failure-once.js";

/**
 * The selected Computer's name, runtime state and internet access, where the
 * host reports them, with the start and internet controls it allows. A host
 * without the instrument leaves `snapshot` null and the page shows less.
 */
/** The header's cost today moves slowly; the open Usage tab reads twice as often. */
const FACTS_POLL_MS = 60_000;
const USAGE_POLL_MS = 30_000;
const internetFailure = "Could not change internet access";

/**
 * What the page says while a Wake is in flight and after one failed: the
 * Computer is starting, or it did not start and why. The host's own reading
 * stands once it says anything else than asleep.
 */
function withStartOutcome(
  snapshot: ComputerInstrumentSnapshot,
  outcome: Readonly<{ pending: boolean; failure: string | null }>,
): ComputerInstrumentSnapshot {
  const { state } = snapshot.runtime;
  if (outcome.pending && (state === "sleeping" || state === "start_failed"))
    return { ...snapshot, runtime: { state: "starting" } };
  if (outcome.failure !== null && state === "sleeping")
    return {
      ...snapshot,
      runtime: { state: "start_failed", reason: outcome.failure },
    };
  return snapshot;
}

export function useComputerInstrument(app: QueryApp | null, visible: boolean) {
  const client = useQueryClient();
  const [usageOpen, setUsageOpen] = useState(false);
  const readable =
    app?.context.get().computerId != null &&
    app.capabilities.has(computerInstrumentRead);
  const controllable =
    readable && app.capabilities.has(computerInstrumentControl);
  const queryKey = queryKeys.of(app, "instrument");
  const query = useQuery({
    ...capabilityQuery(app, computerInstrumentRead, queryKey, () => {
      if (!app) throw new Error("No App connection");
      return readComputerInstrument(app.capabilities);
    }),
    enabled: readable,
    // A waking or queued Computer changes quickly; a running one rarely.
    refetchInterval: (current) => {
      if (!visible) return false;
      const state = current.state.data?.runtime.state;
      return state === "starting" || state === "queued" ? 2_000 : 10_000;
    },
  });
  const usage = useQuery({
    ...capabilityQuery(
      app,
      computerInstrumentRead,
      queryKeys.of(app, "instrument-usage"),
      () => {
        if (!app) throw new Error("No App connection");
        return readComputerUsage(app.capabilities);
      },
    ),
    enabled: readable,
    refetchInterval: visible
      ? usageOpen
        ? USAGE_POLL_MS
        : FACTS_POLL_MS
      : false,
  });
  const instrumentComputer = app?.context.get().computerId ?? null;
  useReportFailureOnce(
    "instrument",
    "Could not read this Computer",
    query,
    instrumentComputer,
  );
  useReportFailureOnce(
    "usage",
    "Could not read Computer usage",
    usage,
    instrumentComputer,
  );
  const stop = useMutation({
    mutationKey: queryKeys.of(app, "instrument-stop"),
    mutationFn: () => {
      if (!app) throw new Error("No App connection");
      return stopInstrumentComputer(app.capabilities);
    },
    onError: (cause) => {
      // A member who may not Stop gets a plain reason, not the App-permission copy.
      if (cause instanceof AppError && cause.code === "CAPABILITY_DENIED")
        toast.error("You don't have permission to stop this Computer.", {
          id: "computer-stop-denied",
          closeButton: true,
        });
      else reportCatchFailure("Could not stop this Computer", cause);
    },
    onSettled: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey, exact: true }),
        client.invalidateQueries({
          queryKey: queryKeys.of(app, "instrument-usage"),
          exact: true,
        }),
      ]);
    },
  });
  const start = useMutation({
    mutationKey: queryKeys.of(app, "instrument-start"),
    mutationFn: () => {
      if (!app) throw new Error("No App connection");
      return startInstrumentComputer(app.capabilities);
    },
    // A failed start is said in place, once: the header's state, the preview
    // and the terminal all read it from `withStartOutcome`, so no toast repeats it.
    onError: reportCaughtError,
    onSettled: () => client.invalidateQueries({ queryKey, exact: true }),
  });
  const startFailure = start.isError ? startFailureReason(start.error) : null;
  const hostState = query.data?.runtime.state;
  const { reset: forgetStartFailure } = start;
  // The failure belongs to the sleep it followed: once the Computer is on its
  // way or up, a later sleep is not a failed start.
  useEffect(() => {
    if (
      startFailure !== null &&
      hostState !== undefined &&
      hostState !== "sleeping"
    )
      forgetStartFailure();
  }, [startFailure, hostState, forgetStartFailure]);
  const internet = useMutation({
    mutationKey: queryKeys.of(app, "instrument-internet"),
    mutationFn: (enabled: boolean) => {
      if (!app) throw new Error("No App connection");
      return setInstrumentInternetAccess(app.capabilities, enabled);
    },
    // A second try says its refusal again, also after the notice was closed.
    onMutate: () => {
      clearComputerUnreachable(internetFailure);
    },
    onError: (cause) => {
      reportCatchFailure(internetFailure, cause);
    },
    onSettled: () => client.invalidateQueries({ queryKey, exact: true }),
  });
  return {
    snapshot:
      readable && query.data
        ? withStartOutcome(query.data, {
            pending: start.isPending,
            failure: startFailure,
          })
        : null,
    usageAvailable: readable,
    watchUsage: setUsageOpen,
    usage: usage.data ?? null,
    usageLoading: usage.isPending,
    usageFailed: usage.isError,
    retryUsage: () => {
      void usage.refetch();
    },
    stop: controllable
      ? {
          run: () => {
            stop.mutate();
          },
          pending: stop.isPending,
        }
      : null,
    start: controllable
      ? {
          run: () => {
            start.mutate();
          },
          pending: start.isPending,
        }
      : null,
    setInternet: controllable
      ? (enabled: boolean) => {
          internet.mutate(enabled);
        }
      : null,
  };
}
