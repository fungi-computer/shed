import { createChromeHost } from "./chrome-host.js";
import type { StoryDefault } from "@ladle/react";
import type {
  ComputerInstrumentSnapshot,
  ComputerProcess,
  ComputerRuntimeState,
} from "@fungi.computer/agar/computer";
import { createQueryClient } from "@fungi.computer/agar/query";
import { Toaster } from "@fungi.computer/caps/components/toaster";
import { QueryClientProvider } from "@tanstack/react-query";
import { useMemo, useState, type ComponentProps } from "react";
import { ShellPanel } from "../src/light-shell/shell-panel.js";
import { NoComputerState } from "../src/computers/no-computer-state.js";
import { ShedWorkspaceView } from "../src/shed-app.js";
import { ShedDataContext } from "../src/shed-data.js";
import { createShedFixture } from "./fixtures.js";
import { sizes } from "./redesign-fixtures.js";

const createOffer = {
  credit: null,
  sizes: Object.values(sizes),
  run: () =>
    Promise.resolve({
      kind: "created" as const,
      computer: {
        computerId: "cmp_new",
        name: "field-notes-2",
        size: "default" as const,
      },
    }),
};

export default { title: "Shed" } satisfies StoryDefault;

const previewUrl = new URL("./field-notes.html", import.meta.url).href;
const minute = 60_000;

/** Processes as the host lists them: two running, one passed, one failed. */
function fixtureProcesses(now: number): ComputerProcess[] {
  return [
    {
      port: 5173,
      id: "proc-dev",
      command: "pnpm dev",
      cwd: "/workspace/field-notes",
      startedAt: now - 134 * minute,
      state: "running",
      exitCode: null,
      sync: "synced",
      endedAt: null,
      endedReason: null,
    },
    {
      port: 3000,
      id: "proc-api",
      command: "node api/server.mjs",
      cwd: "/workspace/field-notes",
      startedAt: now - 52 * minute,
      state: "running",
      exitCode: null,
      sync: "synced",
      endedAt: null,
      endedReason: null,
    },
    {
      port: null,
      id: "proc-test",
      command: "pnpm test",
      cwd: "/workspace/field-notes",
      startedAt: now - 9 * minute,
      state: "exited",
      exitCode: 0,
      sync: "synced",
      endedAt: now - 8 * minute,
      endedReason: null,
    },
    {
      port: null,
      id: "proc-lint",
      command: "pnpm lint",
      cwd: "/workspace/field-notes",
      startedAt: now - 6 * minute,
      state: "exited",
      exitCode: 1,
      sync: "synced",
      endedAt: now - 6 * minute + 4_000,
      endedReason: null,
    },
  ];
}

const output = new Map<string, readonly string[]>(
  Object.entries({
    "proc-dev": [
      "> field-notes@0.1.0 dev",
      "> vite --host 0.0.0.0",
      "",
      "  VITE v6.3.5  ready in 412 ms",
      "",
      "  ➜  Local:   http://localhost:5173/",
      "  ➜  Network: http://10.0.0.4:5173/",
      "12:41:07 [vite] hmr update /src/notes.ts",
      "12:52:30 [vite] page reload src/main.ts",
    ],
    "proc-api": ["listening on :3000", "GET /api/notes 200 4ms"],
    "proc-test": [
      " ✓ notes.test.ts (6 tests) 41ms",
      "",
      " Test Files  1 passed (1)",
    ],
    "proc-lint": [
      "/workspace/field-notes/src/main.ts",
      "  4:7  error  'list' is possibly null",
      "",
      "✖ 1 problem (1 error, 0 warnings)",
    ],
  }),
);

function snapshot(runtime: ComputerRuntimeState): ComputerInstrumentSnapshot {
  return {
    computerId: "Workbench",
    name: "field-notes",
    size: { id: "default", vcpus: 4, memoryGib: 8 },
    rates: [{ kind: "platform-container", hourlyCoefficient: 3000 }],
    runtime,
    backends: [
      {
        id: "backend-1",
        kind: "platform-container",
        status: "ready",
        queuePosition: null,
        hostId: null,
        hostLabel: null,
        folderLabel: null,
        detachable: false,
      },
    ],
    internet: { enabled: true, effective: true, blockedBy: null },
  };
}

export function Workbench({
  runtime = { state: "running" },
  name = "field-notes",
  terminalState = "open",
  terminal = true,
  execOnly = false,
  selected = true,
  ports: portsShown = true,
  bare = false,
  canCreate = false,
  previewsOff = false,
}: {
  runtime?: ComputerRuntimeState | null;
  name?: string;
  terminalState?: NonNullable<
    Parameters<typeof createShedFixture>[0]
  >["terminalState"];
  terminal?: boolean;
  execOnly?: boolean;
  selected?: boolean;
  ports?: boolean;
  /** A Computer whose window may run commands but reads no details: no facts, no Usage, no previews. */
  bare?: boolean;
  /** A member the host lets create Computers: the header offers New Computer. */
  canCreate?: boolean;
  /** A host with port previews switched off. */
  previewsOff?: boolean;
}) {
  const [host] = useState(createChromeHost);
  const [now] = useState(() => Date.now());
  const [client] = useState(createQueryClient);
  const [ports, setPorts] = useState(() =>
    portsShown
      ? [5173, 3000].map((port) => ({
          port,
          previewUrl,
          openMode: "inline" as const,
        }))
      : [],
  );
  const [processes, setProcesses] = useState(() =>
    execOnly
      ? fixtureProcesses(now).slice(2)
      : runtime?.state === "sleeping"
        ? fixtureProcesses(now)
            .slice(0, 2)
            .map((process) => ({
              ...process,
              state: "exited" as const,
              endedAt: now - 38 * minute,
              endedReason: "idle-sleep" as const,
            }))
        : [
            ...fixtureProcesses(now),
            {
              ...fixtureProcesses(now)[0],
              id: "proc-slept",
              command: "pnpm watch",
              state: "exited" as const,
              endedAt: now - 38 * minute,
              endedReason: "idle-sleep" as const,
            },
          ],
  );
  const [selectedOutput, setSelectedOutput] = useState<string | null>(
    execOnly ? null : "proc-dev",
  );
  const [fixture] = useState(() =>
    createShedFixture({
      selected,
      terminal: terminal && !execOnly,
      terminalState,
      execOnly,
      files: true,
    }),
  );
  const app = useMemo(
    () => ({
      ...fixture.app,
      window: { ...fixture.app.window, navigation: host.navigation },
      ui: { ...fixture.app.ui, ...host.status },
    }),
    [fixture, host],
  );
  const selectedProcess =
    processes.find((process) => process.id === selectedOutput) ?? null;
  return (
    <host.Frame>
      <QueryClientProvider client={client}>
        <div className="h-full">
          <Toaster position="bottom-right" />
          <ShedDataContext.Provider
            value={{
              computer: bare
                ? {
                    snapshot: null,
                    start: null,
                    setInternet: null,
                    create: canCreate ? createOffer : null,
                  }
                : runtime === null
                  ? undefined
                  : {
                      create: canCreate ? createOffer : null,
                      snapshot: { ...snapshot(runtime), name },
                      start: { run: () => undefined, pending: false },
                      stop: { run: () => undefined, pending: false },
                      usageAvailable: true,
                      usage: {
                        kind: "recorded",
                        today: {
                          since: now - 24 * 3600000,
                          until: now,
                          awakeMs: 8040000,
                          amountCoefficient: 34725,
                          recordedThrough: now - 60000,
                        },
                        month: {
                          since: now - 4 * 24 * 3600000,
                          until: now,
                          awakeMs: 86400000,
                          amountCoefficient: 372600,
                          recordedThrough: now - 60000,
                        },
                      },
                      setInternet: () => undefined,
                    },
              ports: {
                status:
                  bare || previewsOff
                    ? "not-configured"
                    : selected
                      ? "loaded"
                      : "unavailable",
                items: ports,
                expose: (port) => {
                  setPorts((current) => [
                    ...current,
                    {
                      port,
                      previewUrl,
                      openMode: "inline" as const,
                    },
                  ]);
                  return true as const;
                },
                unexpose: (port) => {
                  setPorts((current) =>
                    current.filter((item) => item.port !== port),
                  );
                  return true as const;
                },
              },
              processes: {
                items: processes,
                loading: false,
                error: null,
                start: ({ command, cwd }) => {
                  const id = `proc-${String(processes.length + 1)}`;
                  setProcesses((current) => [
                    {
                      port: null,
                      id,
                      command,
                      cwd: cwd ?? "/workspace",
                      startedAt: Date.now(),
                      state: "running",
                      exitCode: null,
                      sync: "synced",
                      endedAt: null,
                      endedReason: null,
                    },
                    ...current,
                  ]);
                  setSelectedOutput(id);
                  return true as const;
                },
                stop: (id) => {
                  setProcesses((current) =>
                    current.map((process) =>
                      process.id === id
                        ? {
                            ...process,
                            state: "exited" as const,
                            exitCode: 143,
                            endedAt: Date.now(),
                          }
                        : process,
                    ),
                  );
                },
                output: {
                  query: (id) => ({
                    queryKey: ["fixture-output", id],
                    queryFn: () => {
                      const process = processes.find(
                        (process) => process.id === id,
                      );
                      if (!process) throw new Error("Unknown fixture command");
                      return Promise.resolve({
                        process,
                        lines: output.get(id) ?? [],
                        truncated: false,
                      });
                    },
                  }),
                  processId: selectedOutput,
                  data: selectedProcess
                    ? {
                        process: selectedProcess,
                        lines: output.get(selectedProcess.id) ?? [],
                        truncated: false,
                      }
                    : null,
                  loading: false,
                  failed: false,
                  retry: () => undefined,
                  select: setSelectedOutput,
                },
              },
            }}
          >
            <ShedWorkspaceView
              app={app}
              computerId={selected ? "Workbench" : null}
            />
          </ShedDataContext.Provider>
        </div>
      </QueryClientProvider>
    </host.Frame>
  );
}

/** One running Computer: its preview over the terminal drawer. */
export const ComputerPage = () => <Workbench />;
/** A Home Computer whose window may run commands but not read its details. */
export const HomeComputer = () => (
  <Workbench bare name="liminal-horizon" runtime={null} />
);
/** A member the host lets create Computers sees New Computer in the header. */
export const WithNewComputer = () => <Workbench canCreate />;
/** Nothing exposed yet: one quiet line and the way to expose a port. */
export const NothingToPreview = () => <Workbench ports={false} />;
/** A running Computer that reports a file it cannot save. */
export const UnsavedFiles = () => (
  <Workbench
    runtime={{
      state: "running",
      unsavedFiles: {
        paths: ["/workspace/field-notes/vite.config.ts"],
        total: 1,
      },
    }}
  />
);
export const Sleeping = () => (
  <Workbench
    runtime={{
      state: "sleeping",
      reason: "The Computer slept because it was idle.",
    }}
  />
);
export const Starting = () => <Workbench runtime={{ state: "starting" }} />;
export const Queued = () => (
  <Workbench runtime={{ state: "queued", position: 2 }} />
);
export const StartFailed = () => (
  <Workbench
    runtime={{
      state: "start_failed",
      reason:
        "The host could not reserve enough memory to start this Computer.",
    }}
  />
);
/** The terminal well keeps its place and offers Retry; a toast says what happened. */
export const TerminalFailed = () => <Workbench terminalState="failed" />;
export const TerminalConnecting = () => (
  <Workbench terminalState="connecting" />
);
/** `oyster try`: a local host that runs one command at a time, no terminal. */
export const OysterTry = () => <Workbench execOnly runtime={null} />;
export const TerminalUnavailable = () => <Workbench terminal={false} />;
export const NoComputerSelected = () => <Workbench selected={false} />;
export const PreviewsOff = () => <Workbench previewsOff ports={false} />;
function WithoutComputer({
  create = null,
}: {
  create?: ComponentProps<typeof NoComputerState>["create"];
}) {
  const [host] = useState(() => createChromeHost("No Computer"));
  return (
    <host.Frame>
      <NoComputerState
        app={null}
        create={create}
        absence="team-computers-empty"
      />
    </host.Frame>
  );
}
export const NoComputer = () => <WithoutComputer />;
export const NoComputerNewComputer = () => (
  <WithoutComputer create={createOffer} />
);
export const NoComputerNoCredit = () => (
  <WithoutComputer
    create={{
      ...createOffer,
      credit: {
        message: "Add credit to this Team in Billing to create a Computer.",
        add: () => undefined,
      },
    }}
  />
);

/** Controlled presentation ports: canned command output, no Computer. */
export const Light = () => {
  const fixture = createShedFixture();
  return (
    <div className="flex h-dvh min-h-[560px] flex-col gap-2 p-2">
      <p className="text-xs text-base-content/60">
        Light shell · local visual fixture · canned output, no Computer
      </p>
      <ShellPanel app={fixture.app} computerId="Workbench" />
    </div>
  );
};

/** The actual Shed page inside its host's shared window chrome. */
export const Chrome = () => <Workbench />;
