import { useRef, useState } from "react";
import { fileKeys } from "./computers/file-queries.js";
import { replayKey } from "@fungi.computer/cairn";
import { reportCatchFailure } from "./failure.js";
import { useReportFailureOnce } from "./use-failure-once.js";
import type { ShedProcessCommand } from "./shed-data.js";
import { AppError } from "@fungi.computer/agar";
import {
  type ComputerProcess,
  type ComputerProcessLogs,
  computerProcesses,
  computerProcessSchema,
  type ComputerProcessStart,
} from "@fungi.computer/agar/computer";
import { Option, Schema } from "effect";
import {
  capabilityQuery,
  queryKeys,
  type QueryApp,
} from "@fungi.computer/agar/query";
import {
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
  type UseQueryOptions,
} from "@tanstack/react-query";

const readProcessId = Schema.decodeUnknownOption(
  computerProcessSchema.fields.id,
);

export type ProcessAction = "stopping" | "failed";

/** Inventory belongs to the Computer; pending actions belong to Query. */
export function useShedProcesses(app: QueryApp | null, visible: boolean) {
  const client = useQueryClient();
  const computerId = app?.context.get().computerId ?? null;
  const completed = useRef<{
    computerId: string;
    ids: ReadonlySet<string>;
  } | null>(null);
  async function observeCompletion(
    processes: readonly ComputerProcess[],
    inventory = false,
  ) {
    if (computerId === null) return;
    const previous =
      completed.current?.computerId === computerId
        ? completed.current.ids
        : new Set<string>();
    const exited = processes
      .filter((process) => process.state === "exited")
      .map((process) => process.id);
    // Inventory bounds retained IDs; start/output may arrive before its snapshot.
    completed.current = {
      computerId,
      ids: new Set(inventory ? exited : [...previous, ...exited]),
    };
    if (exited.some((id) => !previous.has(id)))
      await client.invalidateQueries({ queryKey: fileKeys.all(computerId) });
  }
  const [selectedOutput, setSelectedOutput] = useState<{
    computerId: string | null;
    id: string;
  } | null>(null);
  const outputId =
    selectedOutput !== null && selectedOutput.computerId === computerId
      ? selectedOutput.id
      : null;
  const outputOptions = (
    id: string | null,
  ): UseQueryOptions<ComputerProcessLogs, AppError> => ({
    ...capabilityQuery(
      app,
      computerProcesses,
      queryKeys.of(app, "process-output", id),
      async (handle) => {
        if (id === null) throw new Error("Choose a process to read its output");
        const logs = await handle.logs(id);
        await observeCompletion([logs.process]);
        return logs;
      },
    ),
    enabled:
      id !== null &&
      app?.context.get().computerId != null &&
      app.capabilities.has(computerProcesses),
    refetchInterval: (query) =>
      visible && id !== null && query.state.data?.process.state !== "exited"
        ? 2_000
        : false,
  });
  const outputQuery = useQuery(outputOptions(outputId));
  const output = {
    query: outputOptions,
    processId: outputId,
    data: outputQuery.data ?? null,
    loading: outputQuery.isPending,
    failed: outputQuery.isError,
    retry: async () => {
      await outputQuery.refetch();
    },
    select: (id: string | null) => {
      setSelectedOutput(id === null ? null : { computerId, id });
    },
  };
  const enabled =
    app?.context.get().computerId != null &&
    app.capabilities.has(computerProcesses);
  const queryKey = queryKeys.of(app, "processes");
  const query = useQuery({
    ...capabilityQuery(app, computerProcesses, queryKey, async (handle) => {
      const inventory = await handle.list();
      await observeCompletion(inventory.processes, true);
      return inventory;
    }),
    enabled,
    // While anything runs, look every second so an exit shows at once;
    // an idle list settles back to a slow poll.
    refetchInterval: (query) =>
      !visible
        ? false
        : query.state.status === "error"
          ? // A Computer that did not answer is asked again slowly, not every second.
            10_000
          : query.state.data?.processes.some(
                (process) => process.state === "running",
              )
            ? 1_000
            : 10_000,
  });
  // One failure is shown once per streak and per Computer. The Processes tab
  // says it in place when it has no list to show, so no toast joins its note.
  useReportFailureOnce(
    "processes",
    "Could not refresh processes",
    query,
    computerId,
  );
  useReportFailureOnce(
    "process-output",
    "Could not read command output",
    outputQuery,
    computerId,
  );
  // Capture this Computer's handle before a selection change can replace it.
  const handle = enabled ? app.capabilities.require(computerProcesses) : null;
  const stop = useMutation({
    mutationKey: queryKey,
    mutationFn: (id: string) => {
      if (!handle)
        throw new AppError("Processes are not granted", {
          code: "CAPABILITY_DENIED",
          retryable: false,
        });
      return handle.kill(id);
    },
    onError: (cause) => {
      reportCatchFailure("Could not stop the process", cause);
    },
    onSettled: () => client.invalidateQueries({ queryKey, exact: true }),
  });
  const retryIntent = useRef<{ input: string; requestId: string } | null>(null);
  const start = useMutation({
    mutationKey: queryKeys.of(app, "process-start"),
    mutationFn: (input: ComputerProcessStart) => {
      if (!handle)
        throw new AppError("Processes are not granted", {
          code: "CAPABILITY_DENIED",
          retryable: false,
        });
      return handle.start(input);
    },
    onSuccess: (process) => observeCompletion([process]),
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey, exact: true }),
        client.invalidateQueries({
          queryKey: queryKeys.of(app, "ports"),
          exact: true,
        }),
      ]),
  });
  async function startCommand(input: ShedProcessCommand): Promise<boolean> {
    const identity = JSON.stringify(input);
    const intent =
      retryIntent.current?.input === identity
        ? retryIntent.current
        : { input: identity, requestId: replayKey() };
    retryIntent.current = intent;
    try {
      const process = await start.mutateAsync({
        ...input,
        requestId: intent.requestId,
      });
      setSelectedOutput({ computerId, id: process.id });
      if (retryIntent.current === intent) retryIntent.current = null;
      return true;
    } catch (cause) {
      reportCatchFailure("Couldn’t confirm the process start", cause);
      return false;
    }
  }
  const mutations = useMutationState({
    filters: { mutationKey: queryKey, exact: true },
    select: ({ state }) => ({
      id: Option.getOrNull(readProcessId(state.variables)),
      status: state.status,
    }),
  });
  const actions = new Map<string, ProcessAction>();
  for (const { id, status } of mutations) {
    if (id === null) continue;
    // Later attempts replace the previous failure for this row only.
    if (status === "pending") actions.set(id, "stopping");
    else if (status === "error") actions.set(id, "failed");
    else actions.delete(id);
  }
  return { query, stop, actions, enabled, startCommand, output };
}
