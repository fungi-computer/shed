import {
  computerInstrumentControl,
  computerInstrumentRead,
  readComputerInstrument,
  setInstrumentInternetAccess,
  startInstrumentComputer,
} from "@fungi.computer/agar/computer";
import {
  capabilityQuery,
  queryKeys,
  type QueryApp,
} from "@fungi.computer/agar/query";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { reportCatchFailure } from "../failure.js";

/**
 * The selected Computer's name, runtime state and internet access, where the
 * host reports them, with the start and internet controls it allows. A host
 * without the instrument leaves `snapshot` null and the page shows less.
 */
export function useComputerInstrument(app: QueryApp | null, visible: boolean) {
  const client = useQueryClient();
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
