import { BookOpen, ShieldCheck } from "lucide-react";
import { quote } from "shell-quote";
import { toast, Toaster } from "@fungi.computer/caps/components/toaster";
import { reportCatchFailure } from "./failure.js";
import {
  registerCatalog,
  type AppContext,
  type AppRoot,
} from "@fungi.computer/agar";
import { useStore } from "@fungi.computer/agar/react";
import { shedCommands } from "./commands.js";
import {
  computerInstrumentControl,
  computerInstrumentRead,
  computerList,
  computerPorts,
  computerProcesses,
  computerReadFile,
  computerTerminal,
  computerWriteFile,
  computerProcessSchema,
  describeComputerRefusal,
  type ComputerInstrumentSnapshot,
  type ComputerRuntimeState,
} from "@fungi.computer/agar/computer";
import {
  computerUnsavedCountSentence,
  computerUnsavedFilesText,
} from "@fungi.computer/agar/computer-contracts";
import { Option, Schema } from "effect";
import { EmptyState } from "@fungi.computer/caps/blocks/empty-state";
import { useQueryClient } from "@tanstack/react-query";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  computerStateGeneration,
  computerStateKind,
  forgetComputerStates,
  setFailureOnScreen,
  subscribeFailureOnScreen,
} from "./failure.js";
import { useFailureOnScreen } from "./use-failure-once.js";
import { useShedProcesses } from "./shed-processes.js";
import { useShedPorts } from "./shed-ports.js";
import { ShedDataContext, useShedData } from "./shed-data.js";
import type {
  TerminalRuntime,
  TerminalState,
} from "./computers/session-machine.js";
import { ShellPanel } from "./light-shell/shell-panel.js";
import { CommandRunner } from "./computers/command-runner.js";
import {
  ComputerPage,
  type ComputerPageCommand,
} from "./computers/computer-page.js";
import { UsageTab } from "./computers/usage-tab.js";
import { FilesTab } from "./computers/files-tab.js";
import { PortsTab } from "./computers/ports-tab.js";
import { ProcessesTab } from "./computers/processes-tab.js";
import { RuntimeCard } from "./computers/runtime-notes.js";
import {
  coefficientToUsd,
  formatDuration,
  formatHourly,
  formatRecordedCost,
} from "./computers/computer-model.js";
import { PreviewPane, type PreviewPort } from "./computers/preview-pane.js";
import { useComputerInstrument } from "./computers/use-computer-instrument.js";
import { useComputerCreate } from "./computers/use-computer-create.js";
import { NewComputerDialog } from "./computers/new-computer-dialog.js";
import {
  NoComputerState,
  openComputersGuide,
} from "./computers/no-computer-state.js";

const readProcessId = Schema.decodeUnknownOption(
  computerProcessSchema.fields.id,
);

export type ShedAppConnection = Pick<
  AppRoot,
  "capabilities" | "commands" | "context" | "ui" | "window"
> &
  Partial<Pick<AppRoot, "lifecycle">>;

export type ConnectedApp = ShedAppConnection & Pick<AppRoot, "identity">;

type PaletteActions = Readonly<{
  refreshPorts: () => Promise<void>;
  refreshProcesses: () => Promise<void>;
}>;

/** Starts a palette refresh; its toast, not the palette, reports the result. */
function startRefresh(
  action: (() => Promise<void>) | undefined,
  failure: string,
): Promise<void> {
  if (!action)
    toast.info("Shed is still opening. Try again in a moment.", {
      id: failure,
    });
  else
    void action().catch((cause: unknown) => {
      reportCatchFailure(failure, cause);
    });
  return Promise.resolve();
}

export function ShedApp({ app }: { app: ConnectedApp | null }) {
  const appContext = useStore(app?.context) ?? null;
  // The palette's commands live as long as the App, not the workspace: the
  // workspace remounts when the Computer arrives, and a command registered
  // there could vanish mid-run on a cold launch from the palette.
  const palette = useRef<PaletteActions | null>(null);
  useEffect(() => {
    if (!app) return;
    return registerCatalog(
      app.commands,
      shedCommands(
        () =>
          startRefresh(palette.current?.refreshPorts, "Couldn't refresh ports"),
        () =>
          startRefresh(
            palette.current?.refreshProcesses,
            "Couldn't refresh processes",
          ),
      ),
    );
  }, [app]);
  return (
    <>
      {/* Toasts rise from the bottom so they never cover the Run button. */}
      <Toaster position="bottom-right" swipeDirections={["right", "bottom"]} />
      <ShedWorkspace
        key={JSON.stringify([app?.identity.surfaceId, appContext?.computerId])}
        app={app}
        appContext={appContext}
        palette={palette}
      />
    </>
  );
}

/** Ask for this window's Computer access; true when the host saved the grant. */
async function requestComputerAccess(app: ShedAppConnection): Promise<boolean> {
  try {
    const outcome = await app.ui.requestAppPermissions({
      // Details and Usage read through computer.list, Files through readFile.
      computers: ["computer.list", "computer.readFile", "computer.execute"],
    });
    // A grant the person just approved makes what each read said stale, even
    // when it admits the capabilities this window already held.
    if (outcome === "granted") forgetComputerStates();
    return outcome === "granted";
  } catch (cause) {
    reportCatchFailure("Could not open App permissions", cause);
    return false;
  }
}

/** The Computer capabilities this window is granted, as one comparable string. */
function computerGrants(capabilities: ShedAppConnection["capabilities"]) {
  return [
    computerList,
    computerReadFile,
    computerWriteFile,
    computerProcesses,
    computerPorts,
    computerTerminal,
    computerInstrumentRead,
    computerInstrumentControl,
  ]
    .filter((contract) => capabilities.has(contract))
    .map((contract) => contract.id)
    .join(",");
}

/**
 * Call `changed` when this window's Computer grants actually change. The
 * directory's version also bumps on a disconnect, which grants nothing, and
 * on a replacement that grants what it already had; neither is a change.
 */
export function watchComputerGrants(
  app: Pick<ShedAppConnection, "capabilities" | "lifecycle">,
  changed: () => void,
) {
  let known = computerGrants(app.capabilities);
  return app.capabilities.subscribe(() => {
    if (app.lifecycle !== undefined && app.lifecycle.get() !== "connected")
      return;
    const now = computerGrants(app.capabilities);
    if (now === known) return;
    known = now;
    changed();
  });
}

function ShedWorkspace({
  app,
  appContext,
  palette,
}: {
  app: ConnectedApp | null;
  appContext: AppContext | null;
  palette: { current: PaletteActions | null };
}) {
  const computerId = appContext?.computerId ?? null;
  const visible = appContext?.visibility === "visible";
  // A granted permission replaces this window's capabilities in place, with no
  // remount: every read that failed for want of access asks again at once.
  const queryClient = useQueryClient();
  useEffect(
    () =>
      app === null
        ? undefined
        : watchComputerGrants(app, () => {
            forgetComputerStates();
          }),
    [app],
  );
  const grantGeneration = useSyncExternalStore(
    subscribeFailureOnScreen,
    computerStateGeneration,
  );
  const askedAfterGrant = useRef(grantGeneration);
  useEffect(() => {
    if (askedAfterGrant.current === grantGeneration) return;
    askedAfterGrant.current = grantGeneration;
    void queryClient.invalidateQueries();
  }, [grantGeneration, queryClient]);
  const {
    query: portQuery,
    ports,
    status: portStatus,
    setup: portSetup,
    actions: portActions,
    enabled: canListPorts,
    change: changePort,
  } = useShedPorts(app, visible);
  const refreshPorts = useCallback(async () => {
    await portQuery.refetch();
  }, [portQuery.refetch]);
  const {
    query: processQuery,
    stop: stopProcess,
    startCommand,
    output: processOutput,
    actions: processActions,
    enabled: canListProcesses,
  } = useShedProcesses(app, visible);
  const refreshProcesses = useCallback(async () => {
    await processQuery.refetch();
  }, [processQuery.refetch]);
  const instrument = useComputerInstrument(app, visible);
  const create = useComputerCreate(app);
  const computer = { ...instrument, create };
  // The palette has no view of its own, so each refresh answers with a toast
  // that says what it found, never a bare success, and never throws back at
  // the host. A palette run can arrive before Shed has its Computer.
  const opening = computerId === null;
  const checkProcesses = async (): Promise<
    "confirmed" | "unknown" | "failed"
  > => {
    const { data, isError } = await processQuery.refetch();
    if (isError) return "failed";
    return data?.processes.some((process) => process.state === "uncertain")
      ? "unknown"
      : "confirmed";
  };
  const paletteRefresh = {
    refreshPorts: async () => {
      const id = "refresh-ports";
      if (!canListPorts) {
        toast.info(
          opening
            ? "Shed is still opening. Try again in a moment."
            : "Ports aren't available on this Computer.",
          { id },
        );
        return;
      }
      const { data, isError } = await portQuery.refetch();
      // The port query reports its typed failure once for every consumer.
      if (isError) return;
      else if (data && "error" in data)
        toast.info("Ports aren't set up on this Computer.", { id });
      else toast.success("Ports refreshed.", { id });
    },
    refreshProcesses: async () => {
      const id = "refresh-processes";
      if (!canListProcesses) {
        toast.info(
          opening
            ? "Shed is still opening. Try again in a moment."
            : "Processes aren't available on this Computer.",
          { id },
        );
        return;
      }
      const result = await checkProcesses();
      // The process query already reports its typed failure once.
      if (result === "failed") return;
      if (result === "unknown")
        toast.info("Refreshed, but some commands' state is still unknown.", {
          id,
        });
      else toast.success("Processes refreshed.", { id });
    },
  };
  useEffect(() => {
    palette.current = paletteRefresh;
  });

  if (appContext?.teamHasComputers === false)
    return (
      <NoComputerState
        app={app}
        create={create}
        absence="team-computers-empty"
        onAllowAccess={
          app && !appContext.computerAccessGranted
            ? () => {
                void requestComputerAccess(app);
              }
            : undefined
        }
      />
    );

  const processRefusal =
    canListProcesses && processQuery.isError
      ? {
          ...describeComputerRefusal(processQuery.error),
          // The Computer's own state, which the terminal states too.
          state: computerStateKind(processQuery.error),
        }
      : null;
  const processFix =
    processRefusal?.action === "retry"
      ? refreshProcesses
      : processRefusal?.action === "grant" && app
        ? () => {
            void requestComputerAccess(app);
          }
        : undefined;

  return (
    <ShedDataContext.Provider
      value={{
        computer,
        ports: {
          items: ports,
          status: portStatus,
          setup: portSetup,
          failure: portQuery.isError
            ? {
                message: describeComputerRefusal(portQuery.error).message,
                state: computerStateKind(portQuery.error),
              }
            : null,
          actions: portActions,
          refresh: canListPorts ? refreshPorts : undefined,
          expose: canListPorts ? (port) => changePort(port, true) : undefined,
          unexpose: canListPorts
            ? (port) => changePort(port, false)
            : undefined,
        },
        processes: {
          items: canListProcesses
            ? (processQuery.data?.processes ?? null)
            : null,
          loading: canListProcesses && processQuery.isFetching,
          error: processRefusal,
          unavailableReason:
            appContext?.setup?.terminal === "missing"
              ? (appContext.setup.terminalReason ??
                "The command runner is not connected.")
              : undefined,
          output: canListProcesses ? processOutput : undefined,
          fix: processFix,
          actions: processActions,
          refresh: canListProcesses ? refreshProcesses : undefined,
          check: canListProcesses ? checkProcesses : undefined,
          start: canListProcesses ? startCommand : undefined,
          stop: canListProcesses
            ? (id) => {
                stopProcess.mutate(id);
              }
            : undefined,
        },
      }}
    >
      <ShedWorkspaceView
        key={computerId}
        app={app}
        computerId={computerId}
        computerAccessGranted={appContext?.computerAccessGranted === true}
      />
    </ShedDataContext.Provider>
  );
}

const backendLabels = {
  "on-box-vm": "Fungi server",
  "platform-container": "Cloud",
  local: "This machine",
} satisfies Record<
  ComputerInstrumentSnapshot["backends"][number]["kind"],
  string
>;

const sizeLabels = {
  small: "Small",
  default: "Default",
  large: "Large",
  "standard-4": "Standard",
} satisfies Record<
  NonNullable<ComputerInstrumentSnapshot["size"]>["id"],
  string
>;

type HostFacts = Readonly<{
  facts: readonly { label: string; value: string }[];
  price: string | null;
  /** Every rate is zero: self-hosted or local, so Fungi bills nothing. */
  unbilled: boolean;
  /** What an hour awake costs on the hosted backend; null when nothing. */
  hourly: string | null;
}>;

/**
 * What the host reports for this Computer: the price for the header, and the
 * facts for Details (where it runs, how long it has been up, its size).
 */
function hostFacts(
  snapshot: ComputerInstrumentSnapshot | null,
  uptimeSeconds: number | null,
): HostFacts {
  const backend =
    snapshot?.backends.find((item) => item.kind !== "local") ??
    snapshot?.backends[0];
  const rates = snapshot?.rates ?? [];
  const unbilled =
    rates.length > 0 && rates.every((rate) => rate.hourlyCoefficient === 0);
  const hostedRate = rates.find(
    (rate) => rate.kind !== "local" && rate.hourlyCoefficient > 0,
  );
  const prices = unbilled
    ? ["not billed by Fungi"]
    : rates.map((rate) =>
        rate.hourlyCoefficient === 0
          ? "local, not billed"
          : `${rates.length > 1 ? `${backendLabels[rate.kind]} ` : ""}${formatHourly(coefficientToUsd(rate.hourlyCoefficient))}`,
      );
  const facts =
    snapshot === null && uptimeSeconds === null
      ? []
      : [
          {
            label: "Runs on",
            value: backend ? backendLabels[backend.kind] : "—",
          },
          ...(backend?.folderLabel
            ? [{ label: "Folder", value: backend.folderLabel }]
            : []),
          {
            label: "Uptime",
            value: uptimeSeconds === null ? "—" : formatDuration(uptimeSeconds),
          },
          {
            label: "Size",
            value: snapshot?.size ? sizeLabels[snapshot.size.id] : "—",
          },
          {
            label: "Capacity",
            value: snapshot?.size
              ? `${String(snapshot.size.vcpus)} vCPU · ${String(snapshot.size.memoryGib)} GiB`
              : "—",
          },
          {
            label: "Price",
            value: prices.length > 0 ? prices.join(" · ") : "—",
          },
        ];
  return {
    facts,
    price: prices.length > 0 ? prices.join(" · ") : null,
    unbilled,
    hourly: hostedRate
      ? formatHourly(coefficientToUsd(hostedRate.hourlyCoefficient))
      : null,
  };
}

/** What the terminal needs to know of the Computer's runtime. */
function terminalRuntime(
  runtime: ComputerRuntimeState | null,
  start: Readonly<{ run: () => void; pending: boolean }> | null,
): TerminalRuntime {
  switch (runtime?.state) {
    case undefined:
    case "running":
      return { kind: "ready" };
    case "starting":
      return { kind: "starting" };
    case "queued":
      return { kind: "starting", position: runtime.position };
    case "sleeping": {
      const asleep: Extract<TerminalRuntime, { kind: "asleep" }> = {
        kind: "asleep",
      };
      if (runtime.reason !== undefined) asleep.reason = runtime.reason;
      if (start !== null) asleep.wake = start;
      return asleep;
    }
    case "start_failed": {
      const failed: Extract<TerminalRuntime, { kind: "start_failed" }> = {
        kind: "start_failed",
      };
      if (runtime.reason !== undefined) failed.reason = runtime.reason;
      if (start !== null) failed.startAgain = start;
      return failed;
    }
  }
}

/**
 * Says which files, the moment the Computer first reports them. The footer's
 * line stays after it, with the same words and no names.
 */
function useUnsavedFilesNotice(runtime: ComputerRuntimeState | null): void {
  const files = runtime?.state === "running" ? runtime.unsavedFiles : undefined;
  const notice =
    files === undefined
      ? null
      : `${computerUnsavedCountSentence(files)}. Which files: ${computerUnsavedFilesText(files)}.${files.failed === undefined ? "" : " Its disk may be full: delete files you don't need."}`;
  useEffect(() => {
    if (notice !== null)
      toast.warning(notice, { id: `unsaved-files:${notice}` });
  }, [notice]);
}

/** How long Shed waits for the host's first context before showing an absence. */
const SETTLE_MS = 400;

/** False until `ms` after mount, so a first paint can wait for the host. */
function useSettled(ms: number): boolean {
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => {
      setSettled(true);
    }, ms);
    return () => {
      clearTimeout(timer);
    };
  }, [ms]);
  return settled;
}

/**
 * Seconds awake, from the terminal's reading and the time since it arrived.
 * It ticks every second while the Computer is under a minute old, so a fresh
 * Computer does not sit at "up 1s", and every 30 seconds after that.
 */
function useUptime(
  reading: Readonly<{ seconds: number; at: number }> | null,
): number | null {
  const [now, setNow] = useState(() => Date.now());
  const total =
    reading === null
      ? null
      : reading.seconds + Math.max(0, Math.floor((now - reading.at) / 1000));
  const young = total !== null && total < 60;
  useEffect(() => {
    if (reading === null) return;
    setNow(Date.now());
    const timer = setInterval(
      () => {
        setNow(Date.now());
      },
      young ? 1_000 : 30_000,
    );
    return () => {
      clearInterval(timer);
    };
  }, [reading, young]);
  return total;
}

/**
 * The Computer page for the window's Computer. Computer/Agar owns every
 * readout and admission; Ladle supplies fixtures through the same context.
 */
export function ShedWorkspaceView({
  app,
  computerId,
  computerAccessGranted = false,
}: ShedWorkspaceViewProps) {
  const terminalAvailable =
    computerId !== null && app?.capabilities.has(computerTerminal) === true;
  const data = useShedData();
  const {
    computer,
    ports: {
      items: ports,
      status: portStatus,
      failure: portFailure,
      setup: portSetup,
    },
    processes: { items: processes },
  } = data;
  // The terminal card already says the Computer's state; the Preview pane
  // then says nothing rather than saying it again, or worse, wrongly.
  const terminalSaysIt = useFailureOnScreen("terminal");
  const snapshot = computer?.snapshot ?? null;
  const liveContext = useStore(app?.context);
  const openRequest = liveContext?.openRequest ?? null;
  const execOnly = liveContext?.setup?.terminal === "exec-only";
  const runtimeMissing = liveContext?.setup?.terminal === "missing";
  /** Null until the member picks a view; the page then rests on its own. */
  const [tab, setTab] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const watchUsage = computer?.watchUsage;
  useEffect(() => {
    watchUsage?.(tab === "usage");
  }, [watchUsage, tab]);
  const [terminalVisits, setTerminalVisits] = useState(0);
  const [terminalCommand, setTerminalCommand] = useState<Readonly<{
    id: number;
    command: string;
    computerId: string;
  }> | null>(null);
  const openDirectory =
    terminalAvailable && !execOnly
      ? (directory: string) => {
          setTerminalCommand((previous) => ({
            id: (previous?.id ?? 0) + 1,
            command: `cd -- ${quote([directory])}`,
            computerId,
          }));
        }
      : undefined;
  const settled = useSettled(SETTLE_MS);
  const waitingForContext =
    !settled && (computerId === null || liveContext?.setup === undefined);
  useEffect(() => {
    if (!waitingForContext || !terminalAvailable || execOnly) return;
    // Reads already run while setup settles. Reserve the terminal's notice
    // ownership until its panel mounts and takes over in the same commit.
    setFailureOnScreen("terminal", true);
    return () => {
      setFailureOnScreen("terminal", false);
    };
  }, [waitingForContext, terminalAvailable, execOnly]);
  const [previewPort, setPreviewPort] = useState<number | null>(null);
  const handledOpenRequest = useRef<string | null>(null);
  const [processNavigation, setProcessNavigation] = useState<Readonly<{
    requestId: string;
    processId: string;
  }> | null>(null);
  useEffect(() => {
    if (
      computerId === null ||
      openRequest?.kind !== "navigate" ||
      handledOpenRequest.current === openRequest.requestId
    )
      return;
    const values = openRequest.params.filter(({ key }) => key === "process");
    if (values.length !== 1) return;
    const processId = Option.getOrNull(readProcessId(values[0]?.value));
    if (processId === null) return;
    handledOpenRequest.current = openRequest.requestId;
    setProcessNavigation({ requestId: openRequest.requestId, processId });
    setTab("processes");
  }, [computerId, openRequest]);
  const [terminal, setTerminal] = useState<{
    name: string | null;
    state: TerminalState;
    uptime: Readonly<{ seconds: number; at: number }> | null;
  } | null>(null);
  const onTerminalStatus = useCallback(
    (status: {
      name: string | null;
      state: TerminalState;
      uptimeSeconds: number | null;
    }) => {
      setTerminal((current) => ({
        name: status.name,
        state: status.state,
        // Only an open terminal knows how long the Computer has been up. While
        // it connects, retries or has failed, the last reading would show a
        // stale "up 1s" next to a Computer that cannot be reached.
        uptime:
          status.state !== "open"
            ? null
            : status.uptimeSeconds === null
              ? (current?.uptime ?? null)
              : current?.uptime?.seconds === status.uptimeSeconds
                ? current.uptime
                : { seconds: status.uptimeSeconds, at: Date.now() },
      }));
    },
    [],
  );
  const uptime = useUptime(
    snapshot === null || snapshot.runtime.state === "running"
      ? (terminal?.uptime ?? null)
      : null,
  );
  const openPreview = (port: PreviewPort) => {
    if (port.openMode === "external-only") {
      window.open(port.previewUrl, "_blank", "noopener,noreferrer");
      return;
    }
    setPreviewPort(port.port);
    setTab("preview");
  };

  useUnsavedFilesNotice(snapshot?.runtime ?? null);

  // A host publishes its Computer and setup a moment after Shed mounts; an
  // empty page for that moment beats flashing a wrong state.
  if (waitingForContext)
    return <main aria-busy="true" className="h-full bg-base-100" />;

  if (computerId === null && !runtimeMissing)
    return (
      <NoComputerState
        app={app}
        create={computer?.create ?? null}
        absence="computer-context"
        description={
          computerAccessGranted
            ? "Shed runs on a Computer your Team owns, and none is attached here."
            : "Allow Computer access to run Shed on one of your Team's Computers."
        }
        onAllowAccess={
          app && !computerAccessGranted
            ? () => {
                void requestComputerAccess(app);
              }
            : undefined
        }
      />
    );

  // Only a missing command runner reaches this: a Computer cannot help it.
  if (computerId === null || runtimeMissing)
    return (
      <main className="flex h-full min-h-0 flex-col bg-base-100 text-base-content">
        <EmptyState
          data-absence="computer-runtime"
          role="status"
          variant="list"
          title="Commands are unavailable"
          description={
            liveContext?.setup?.terminalReason ??
            "The command runner is not connected. Reopen Shed to reconnect."
          }
          actionList={[
            {
              label: "How Computers work",
              icon: <BookOpen />,
              meta: "docs",
              onSelect: openComputersGuide,
            },
          ]}
        />
      </main>
    );

  const runningProcesses = processes?.filter(
    (process) => process.state === "running",
  ).length;
  const runtime = snapshot?.runtime ?? null;
  const start = computer?.start ?? null;
  const stop = computer?.stop ?? null;
  const action: ComputerPageCommand | undefined =
    execOnly && app
      ? {
          id: "add-hosted-computer",
          label: "Add a hosted Computer",
          run: () => {
            void app.ui.openSetup("computer").then(
              (result) => {
                if (result === "unavailable")
                  toast.info("Computer setup isn't available on this host.");
              },
              (cause: unknown) => {
                reportCatchFailure("Could not open Computer setup", cause);
              },
            );
          },
        }
      : undefined;
  // The host power command wakes or stops: on while running,
  // off while asleep. Starting and queued Computers show it on and busy.
  const hostedRunning = snapshot?.backends.some(
    (backend) => backend.kind !== "local",
  );
  const power =
    execOnly || runtime === null
      ? undefined
      : (runtime.state === "sleeping" || runtime.state === "start_failed") &&
          start
        ? {
            on: false,
            pending: start.pending,
            label: "Asleep: turn on to wake",
            onChange: start.run,
          }
        : runtime.state === "running" && stop && hostedRunning
          ? {
              on: true,
              pending: stop.pending,
              label: "Running: turn off to stop",
              onChange: stop.run,
            }
          : runtime.state === "starting" || runtime.state === "queued"
            ? {
                on: true,
                pending: true,
                label: "Starting: it will be on in a moment",
                onChange: () => undefined,
              }
            : undefined;
  const runtimeAction =
    start && runtime?.state === "sleeping"
      ? { label: "Wake", run: start.run, pending: start.pending }
      : start && runtime?.state === "start_failed"
        ? { label: "Start again", run: start.run, pending: start.pending }
        : stop && runtime?.state === "queued"
          ? { label: "Cancel", run: stop.run, pending: stop.pending }
          : null;
  // Commands run but this window may not read the Computer's details: Stop,
  // Usage, Files and the facts line all need the list right as well.
  const detailsMissing =
    terminalAvailable &&
    !execOnly &&
    snapshot === null &&
    computer?.usageAvailable !== true &&
    !app.capabilities.has(computerInstrumentRead);
  const newComputer = computer?.create ?? null;
  const headerAction: ComputerPageCommand | undefined = detailsMissing
    ? {
        id: "allow-details",
        label: "Allow Computer access",
        run: () => {
          void requestComputerAccess(app);
        },
      }
    : action;
  const setInternet = computer?.setInternet ?? null;
  const name = snapshot?.name ?? terminal?.name ?? "This Computer";
  const todayCost =
    computer?.usage?.kind === "recorded"
      ? formatRecordedCost(computer.usage.today)
      : null;
  const host = hostFacts(snapshot, uptime);
  // A Computer Fungi does not bill says so in the strip, not a zero figure.
  const cost = host.unbilled
    ? host.price
    : todayCost === null
      ? null
      : `${todayCost} today`;
  // When the strip shows today's cost, the hourly rate stays in Details.
  const facts = host.facts;
  const canReadFiles = app?.capabilities.has(computerList) === true;
  // A host with neither a terminal nor previews has nothing for the Preview
  // tab to show, so the command runner takes the page.
  // Previews switched off leave no entry behind, unless the host says how to
  // switch them on.
  const showPreview = execOnly
    ? portStatus !== "not-configured" && portStatus !== "unavailable"
    : portStatus !== "not-configured" || portSetup !== undefined;
  // The terminal has the whole page until something is running to preview.
  const resting = showPreview && ports?.length ? "preview" : "terminal";
  return (
    <>
      <ComputerPage
        app={app}
        uptime={uptime}
        openCost={
          // An open terminal keeps the Computer awake, hidden tab or not.
          terminal?.state === "open" &&
          runtime?.state === "running" &&
          power?.on &&
          host.hourly !== null
            ? { hourly: host.hourly, stopping: power.pending, stop: stop?.run }
            : undefined
        }
        computerId={computerId}
        name={name}
        runtime={runtime}
        facts={
          execOnly && snapshot === null
            ? [
                { label: "Runs on", value: "Local" },
                ...facts.filter((fact) => fact.label !== "Runs on"),
              ]
            : facts
        }
        cost={cost}
        power={power}
        asleep={
          runtime && runtime.state !== "running" ? (
            <RuntimeCard
              name={name}
              runtime={runtime}
              processes={processes}
              action={runtimeAction}
            />
          ) : undefined
        }
        action={headerAction}
        onNewComputer={
          newComputer
            ? () => {
                setCreating(true);
              }
            : undefined
        }
        internet={
          snapshot?.internet && setInternet
            ? { on: snapshot.internet.enabled, onChange: setInternet }
            : undefined
        }
        tab={tab}
        resting={resting}
        onTabChange={setTab}
        tabs={[
          ...(showPreview
            ? [
                {
                  id: "preview",
                  label: "Preview",
                  content: (
                    <PreviewPane
                      silent={
                        !terminalSaysIt
                          ? null
                          : portFailure?.state === "denied"
                            ? "Waiting for access."
                            : runtime?.state === "start_failed"
                              ? ""
                              : (runtime !== null &&
                                    runtime.state !== "running") ||
                                  (portFailure?.state ?? null) !== null
                                ? "Waiting for your Computer."
                                : null
                      }
                      failure={portFailure?.message ?? null}
                      onRetry={
                        data.ports.refresh
                          ? () => {
                              void data.ports.refresh?.();
                            }
                          : undefined
                      }
                      ports={ports}
                      status={portStatus}
                      setup={portSetup}
                      processes={processes}
                      port={previewPort}
                      onPortChange={setPreviewPort}
                      onExpose={() => {
                        setTab("ports");
                      }}
                      onUseTerminal={
                        terminalAvailable
                          ? () => {
                              setTerminalVisits((count) => count + 1);
                            }
                          : undefined
                      }
                    />
                  ),
                },
              ]
            : []),

          // A host without a terminal runs commands in the drawer instead.
          ...(execOnly
            ? []
            : [
                {
                  id: "processes",
                  label: "Processes",
                  count: runningProcesses,
                  content: (
                    <ProcessesTab
                      processes={data.processes}
                      ports={ports}
                      onPreview={openPreview}
                      focusProcess={processNavigation}
                      active={tab === "processes"}
                    />
                  ),
                },
              ]),
          ...(portStatus === "not-configured"
            ? []
            : [
                {
                  id: "ports",
                  label: "Ports",
                  count: ports?.length ?? 0,
                  content: (
                    <PortsTab
                      ports={data.ports}
                      processes={processes}
                      onPreview={openPreview}
                    />
                  ),
                },
              ]),
          ...(app && canReadFiles
            ? [
                {
                  id: "files",
                  label: "Files",
                  content: (
                    <FilesTab
                      active={
                        tab === "files" && liveContext?.visibility !== "hidden"
                      }
                      app={app}
                      computerId={computerId}
                      onOpenInTerminal={openDirectory}
                      unsaved={
                        runtime?.state === "running"
                          ? runtime.unsavedFiles
                          : undefined
                      }
                    />
                  ),
                },
              ]
            : []),
          ...(computer?.usageAvailable
            ? [
                {
                  id: "usage",
                  label: "Usage",
                  content: (
                    <UsageTab
                      usage={computer.usage ?? null}
                      loading={computer.usageLoading ?? false}
                      failed={computer.usageFailed ?? false}
                      retry={computer.retryUsage}
                    />
                  ),
                },
              ]
            : []),
        ]}
        terminal={
          app && terminalAvailable && !execOnly ? (
            <ShellPanel
              key={computerId}
              app={app}
              computerId={computerId}
              runtime={
                stop?.pending
                  ? { kind: "stopping" }
                  : terminalRuntime(runtime, start)
              }
              allowAccess={() => requestComputerAccess(app)}
              appHidden={liveContext?.visibility === "hidden"}
              onStatusChange={onTerminalStatus}
              commandRequest={
                terminalCommand?.computerId === computerId
                  ? terminalCommand
                  : null
              }
              openRuntimeSetup={() => app.ui.openSetup("computer")}
            />
          ) : execOnly ? (
            <CommandRunner previews={showPreview} processes={data.processes} />
          ) : (
            <EmptyState
              className="h-full bg-base-200"
              data-absence="terminal-permission"
              role="status"
              variant="list"
              title="Commands are unavailable"
              description="Shed can’t run commands on this Computer until it has Computer access."
              actionList={
                app
                  ? [
                      {
                        label: "Allow Computer access",
                        icon: <ShieldCheck />,
                        onSelect: () => {
                          void requestComputerAccess(app);
                        },
                      },
                    ]
                  : []
              }
            />
          )
        }
        terminalRequest={
          terminalVisits === 0 && terminalCommand?.computerId !== computerId
            ? undefined
            : terminalVisits +
              (terminalCommand?.computerId === computerId
                ? terminalCommand.id
                : 0)
        }
        terminalLabel={execOnly ? "Commands" : undefined}
      />
      {newComputer ? (
        <NewComputerDialog
          open={creating}
          onOpenChange={setCreating}
          sizes={newComputer.sizes}
          credit={newComputer.credit}
          onCreate={newComputer.run}
        />
      ) : null}
    </>
  );
}

export type ShedWorkspaceViewProps = {
  app: ShedAppConnection | null;
  computerId: string | null;
  computerAccessGranted?: boolean;
};
