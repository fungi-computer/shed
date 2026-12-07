import { AppError } from "@fungi.computer/agar";
import { toast } from "@fungi.computer/caps/components/toaster";
import { useState } from "react";
import {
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
import { reportCatchFailure } from "../failure.js";
import { useReportFailureOnce } from "../use-failure-once.js";

/**
 * The selected Computer's name, runtime state and internet access, where the
 * host reports them, with the start and internet controls it allows. A host
 * without the instrument leaves `snapshot` null and the page shows less.
 */
/** The header's cost today moves slowly; the open Usage tab reads twice as often. */
const FACTS_POLL_MS = 60_000;
const USAGE_POLL_MS = 30_000;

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
    onError: (cause) => {
      reportCatchFailure("Could not start this Computer", cause);
    },
    onSettled: () => client.invalidateQueries({ queryKey, exact: true }),
  });
  const internet = useMutation({
    mutationKey: queryKeys.of(app, "instrument-internet"),
    mutationFn: (enabled: boolean) => {
      if (!app) throw new Error("No App connection");
      return setInstrumentInternetAccess(app.capabilities, enabled);
    },
    onError: (cause) => {
      reportCatchFailure("Could not change internet access", cause);
    },
    onSettled: () => client.invalidateQueries({ queryKey, exact: true }),
  });
  return {
    snapshot: readable ? (query.data ?? null) : null,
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
