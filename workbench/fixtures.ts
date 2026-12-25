import { createPreviewCommands } from "@fungi.computer/agar-browser";
import type { AppContext, AppRoot } from "@fungi.computer/agar";
import {
  AppError,
  createCapabilityRegistry,
  inertHostNavigation,
} from "@fungi.computer/agar";
import { appMethods } from "@fungi.computer/agar/backend";
import {
  computerList,
  computerReadFile,
  computerTerminal,
} from "@fungi.computer/agar/computer";
import { runCommandInputSchema } from "../src/light-shell/run-command-contract.js";

type ShedConnection = Pick<
  AppRoot,
  "capabilities" | "commands" | "context" | "ui" | "window"
>;

/** Visual review never grants anything; host affordances decline politely. */
const previewUi: AppRoot["ui"] = {
  requestAppPermissions: () => Promise.resolve("declined"),
  openNavigation: () => Promise.resolve(),
  reportStatus: () => Promise.resolve(),
  onStatusAction: () => () => undefined,
  openTeamBilling: () => Promise.resolve(),
  requestComputerChoice: () => Promise.reject(new Error("No picker")),
  requestBrowserAction: () => {
    throw new Error("Unexpected browser action");
  },
  openSetup: () => Promise.resolve("unavailable"),
  openDesktopSettings: () => Promise.resolve(),
  reportAgentSessionSelection: () => Promise.resolve(),
  notify: () => Promise.resolve(),
  clearNotice: () => Promise.resolve(),
  onNoticeAction: () => () => undefined,
};

/** Names and canned command output for README screenshots. */
export type Showcase = {
  computer: string;
  team: string;
  outputs: Readonly<Record<string, string>>;
  /** Recorded PTY bytes for a README scene, delivered through the normal stream. */
  initialCommands?: readonly string[];
};
type ShowcaseNames = Partial<Showcase>;

/** A local stream for visual review. It echoes input; it never executes commands. */
function previewTerminal(names: ShowcaseNames = {}) {
  const encoder = new TextEncoder();
  const transcript = names.initialCommands
    ?.map((command) => {
      const output = names.outputs?.[command];
      if (output === undefined)
        throw new Error(`Missing recorded output for ${command}`);
      return `$ ${command}\r\n${output.replaceAll("\n", "\r\n")}`;
    })
    .join("");
  let controller: ReadableStreamDefaultController<Uint8Array> | undefined;
  let closed = false;
  const output = new ReadableStream<Uint8Array>({
    start(next) {
      controller = next;
      next.enqueue(
        encoder.encode(
          (names.computer
            ? ""
            : "Shed visual preview — local terminal fixture\r\n" +
              "No Computer commands run from this page.\r\n\r\n") +
            (transcript ?? "") +
            "$ " +
            // Recorded scenes hide the terminal cursor, as capture hides the browser caret.
            (names.initialCommands?.length ? "\x1b[?25l" : ""),
        ),
      );
    },
    cancel() {
      closed = true;
    },
  });
  const input = new WritableStream<Uint8Array>({
    write(chunk) {
      if (!closed) controller?.enqueue(chunk);
    },
  });
  const close = () => {
    if (closed) return;
    closed = true;
    controller?.close();
  };
  return {
    information: () =>
      Promise.resolve({
        computerName: names.computer ?? "Workbench",
        teamName: names.team ?? "Preview",
        modelDoor: names.computer ?? "Workbench",
        uptimeSeconds: 2 * 3600 + 14 * 60,
        version: "workbench",
      }),
    output: () => Promise.resolve(output),
    input: () => Promise.resolve(input),
    resize: () => Promise.resolve(),
    close: () => {
      close();
      return Promise.resolve();
    },
    [Symbol.dispose]: close,
  };
}

/** A small project tree for the Files tab; nothing here is read from a Computer. */
const workspaceFiles = new Map<string, string>([
  [
    "/workspace/field-notes/package.json",
    '{\n  "name": "field-notes",\n  "private": true,\n  "scripts": {\n    "dev": "vite --host 0.0.0.0",\n    "build": "vite build",\n    "test": "vitest run"\n  }\n}\n',
  ],
  [
    "/workspace/field-notes/README.md",
    "# Field Notes\n\nNotes from the trail, served by Vite on port 5173.\n",
  ],
  [
    "/workspace/field-notes/src/main.ts",
    'import { notes } from "./notes";\n\nconst list = document.querySelector("ul");\nfor (const note of notes) {\n  const item = document.createElement("li");\n  item.textContent = note.title;\n  list?.append(item);\n}\n',
  ],
  [
    "/workspace/field-notes/src/notes.ts",
    'export const notes = [\n  { title: "Moss on north walls" },\n  { title: "Lichen survey, Oct 30" },\n  { title: "Spore print colours" },\n];\n',
  ],
  ["/workspace/field-notes/vite.config.ts", "export default {};\n"],
]);

function provideFiles(
  capabilities: ReturnType<typeof createCapabilityRegistry>,
) {
  const modifiedAt = Date.now() - 4 * 60_000;
  capabilities.provide(computerList, {
    list: ({ path, offset, limit }) => {
      const prefix = `${path.replace(/\/$/, "")}/`;
      const entries = new Map<
        string,
        {
          name: string;
          type: "file" | "directory";
          size: number;
          modifiedAt: number;
        }
      >();
      for (const [name, contents] of workspaceFiles) {
        if (!name.startsWith(prefix)) continue;
        const relative = name.slice(prefix.length);
        const segment = relative.split("/")[0] ?? relative;
        entries.set(segment, {
          name: segment,
          type: relative.includes("/") ? "directory" : "file",
          size: contents.length,
          modifiedAt,
        });
      }
      const listing = [...entries.values()];
      return Promise.resolve({
        path,
        entries: listing.slice(offset, offset + limit),
        nextOffset: offset + limit < listing.length ? offset + limit : null,
      });
    },
  });
  capabilities.provide(computerReadFile, {
    open: ({ path }) => {
      const content = workspaceFiles.get(path);
      return Promise.resolve({
        response: () =>
          Promise.resolve(
            new Response(content ?? null, {
              headers: { "content-type": "application/octet-stream" },
              status: content === undefined ? 404 : 200,
            }),
          ),
        close: () => Promise.resolve(),
        [Symbol.dispose]() {
          /* Story read owns no remote resource. */
        },
      });
    },
  });
}

export function createShedFixture({
  selected = true,
  terminal = true,
  terminalState = "open",
  files = false,
  execOnly = false,
  showcase,
}: {
  selected?: boolean;
  terminal?: boolean;
  terminalState?: "open" | "connecting" | "failed" | "closed";
  /** Offer the Computer's files, as a host that grants `computer.list` does. */
  files?: boolean;
  /** A host that runs one command at a time and has no terminal. */
  execOnly?: boolean;
  /** Real-looking names and command output instead of the preview defaults. */
  showcase?: Showcase;
} = {}) {
  let context: AppContext = {
    computerId: selected ? (showcase?.computer ?? "Workbench") : null,
    focus: { editing: false, surface: null },
    visibility: "visible",
    openRequest: null,
  };
  if (execOnly)
    context = {
      ...context,
      setup: {
        models: "unknown",
        media: "unknown",
        git: "unknown",
        terminal: "exec-only",
      },
    };
  const listeners = new Set<(value: AppContext) => void>();
  const capabilities = createCapabilityRegistry();
  if (terminal)
    capabilities.provide(computerTerminal, {
      open: () => {
        if (terminalState === "connecting") return new Promise(() => undefined);
        if (terminalState === "failed")
          return Promise.reject(
            new AppError("Terminal transport timed out", {
              code: "HOST_FAILURE",
              retryable: true,
              reason: "timed_out",
            }),
          );
        const session = previewTerminal(showcase);
        if (terminalState === "closed") session[Symbol.dispose]();
        return Promise.resolve(session);
      },
    });
  if (files) provideFiles(capabilities);
  // Canned light-shell output: the preview never runs a Computer command.
  capabilities.provide(appMethods, {
    call: (_method: string, input: string) => {
      const request = runCommandInputSchema.parse(JSON.parse(input));
      return Promise.resolve({
        exitCode: 0,
        stdout:
          showcase?.outputs[request.command.replace(/^export [^;]*; /, "")] ??
          (request.command.endsWith("pwd")
            ? `${request.cwd ?? "/workspace"}\n`
            : "src\npackage.json\nREADME.md\n"),
        stderr: "",
        stdoutTruncated: false,
        stderrTruncated: false,
      });
    },
  });
  const app: ShedConnection = {
    window: {
      navigation: inertHostNavigation,
      onRecoverUnsavedText: () => () => undefined,
      onBeforeClose: () => () => undefined,
    },
    ui: previewUi,
    commands: createPreviewCommands(),
    capabilities,
    context: {
      get: () => context,
      subscribe: (listener) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    },
  };
  return {
    app,
    selectComputer(computerId: string | null) {
      context = { ...context, computerId };
      listeners.forEach((listener) => {
        listener(context);
      });
    },
  };
}

/** The Fernwood Garden Co. Computer the README screenshots show. */
export const fernwoodShowcase: Showcase = {
  computer: "fernwood-studio",
  team: "Fernwood Garden Co.",
  initialCommands: ["ls", "cat package.json | jq .scripts", "rg notes src"],
  outputs: {
    ls: "README.md\nnode_modules\npackage.json\nsrc\nvite.config.ts\n",
    "cat package.json | jq .scripts":
      '{\n  "dev": "vite --host 0.0.0.0",\n  "build": "vite build",\n  "test": "vitest run"\n}\n',
    "rg notes src":
      'src/main.ts:1:import { notes } from "./notes";\nsrc/main.ts:4:for (const note of notes) {\nsrc/notes.ts:1:export const notes = [\n',
  },
};
