import { KeycapButton } from "@fungi.computer/caps/components/keycap";
import { toast } from "@fungi.computer/caps/components/toaster";
import {
  forgetComputerStates,
  reportCaughtError,
  reportCatchFailure,
  setFailureOnScreen,
} from "./failure.js";
import {
  computerSession,
  type TerminalRuntime,
  type TerminalState,
} from "./computers/session-machine.js";
import type { AppRoot } from "@fungi.computer/agar";
import {
  computerTerminal,
  openComputerTerminal,
  type ComputerTerminalInformation,
} from "@fungi.computer/agar/computer";
import { LoadingState } from "@fungi.computer/caps/blocks/loading-state";
import { EmptyState } from "@fungi.computer/caps/blocks/empty-state";
import { Button } from "@fungi.computer/caps/components/button";
import { Loader } from "@fungi.computer/caps/components/loader";
import { Screen } from "@fungi.computer/caps/components/surface";
import { terminalPalette } from "@fungi.computer/stipe";
import { getTheme, subscribeTheme } from "@fungi.computer/stipe/theme";
import { FitAddon, Terminal } from "ghostty-web";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useReducer,
  useState,
  type ReactNode,
} from "react";

import { loadGhostty, loadTerminalFont } from "./ghostty-runtime.js";
import type { LightRunInput, LightRunResult } from "./light-shell/connector.js";
import { LightController, type LightView } from "./light-shell/controller.js";
import type { KeyInput } from "./light-shell/discipline.js";
import { renderConnecting, renderWelcome } from "./terminal-welcome.js";

type TerminalSession = Awaited<ReturnType<typeof openComputerTerminal>>;
type TerminalSize = Readonly<{ cols: number; rows: number }>;
const MAX_THEME_REPLAY_BYTES = 4 * 1024 * 1024;
const TERMINAL_FONT_SIZE = 13;
// One shell per Computer for this window. The host remembers it for the browser
// tab, so a reload or a reopened window comes back to the same shell.
const SHELL_PANE = "shed";

export type TerminalStatus = Readonly<{
  name: string | null;
  state: TerminalState;
  information: ComputerTerminalInformation | null;
  /** A connect is being retried after the Computer did not answer. */
  retrying: boolean;
}>;

/** Present when the light shell fronts this terminal; absent means full only. */
export type LightShellPort = Readonly<{
  runLight: (
    input: LightRunInput,
    signal: AbortSignal,
  ) => Promise<LightRunResult>;
}>;

const IDLE_VIEW: LightView = {
  phase: "idle",
  route: "light",
  routeLabel: "light shell",
  busy: false,
};
const MAX_LOG_ROWS = 500;
/** What the terminal surface hands the light controller: keys, text, layout. */
type LightInput = Readonly<{
  key: (event: KeyInput) => boolean;
  input: (data: string) => boolean;
  repaint: (columns: number) => void;
  setColumns: (columns: number) => void;
  reopen: () => void;
}>;

/** Replay access without ownership of the terminal or its production session. */
export type TerminalFilmHandle = Pick<
  Terminal,
  "write" | "reset" | "resize"
> & {
  /** Resolve after current cells have been drawn to the canvas, ready for capture. */
  readonly paint: () => Promise<void>;
};

const READY: TerminalRuntime = { kind: "ready" };

export function TerminalPanel({
  app,
  computerId,
  screen,
  light,
  onStatusChange,
  onTerminalReady,
  openRuntimeSetup,
  commandRequest,
  runtime = READY,
  allowAccess,
  appHidden = false,
}: {
  commandRequest?: Readonly<{ id: number; command: string }> | null;
  /** What the Computer is doing, when its details are known. */
  runtime?: TerminalRuntime;
  /** Ask the host for this window's Computer access; true when it was granted. */
  allowAccess?: () => Promise<boolean>;
  /** The App window is not visible: automatic retries wait for it. */
  appHidden?: boolean;
  app: Pick<AppRoot, "capabilities"> & Partial<Pick<AppRoot, "lifecycle">>;
  computerId: string;
  screen?: ReactNode;
  light?: LightShellPort;
  onStatusChange?: (status: TerminalStatus) => void;
  /** Optional film/replay access; omitted in production. Valid until unmount. */
  onTerminalReady?: (handle: TerminalFilmHandle) => void;
  /** Ask the host to help set up a Computer runtime; absent on hosts without one. */
  openRuntimeSetup?: () => Promise<"opened" | "unavailable">;
}) {
  const [setupWaiting, setSetupWaiting] = useState(false);
  const [displayRetry, setDisplayRetry] = useState(0);
  const paneRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const terminalRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const filmHandleRef = useRef<TerminalFilmHandle | null>(null);
  const outputHistory = useRef<Uint8Array[]>([]);
  const outputHistoryBytes = useRef(0);
  const writerRef = useRef<WritableStreamDefaultWriter<Uint8Array> | null>(
    null,
  );
  const sessionRef = useRef<TerminalSession | null>(null);
  const [terminalReady, setTerminalReady] = useState(false);
  const [sessionState, send] = useReducer(
    computerSession.step,
    computerSession.create(computerId, runtime),
  );
  useEffect(() => {
    send({ type: "computer", computerId, runtime });
  }, [computerId, runtime]);
  const [computerName, setComputerName] = useState<string | null>(null);
  const [information, setInformation] =
    useState<ComputerTerminalInformation | null>(null);
  const [tabHidden, setHidden] = useState(() => document.hidden);
  useEffect(() => {
    const sync = () => {
      setHidden(document.hidden);
    };
    document.addEventListener("visibilitychange", sync);
    return () => {
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);
  const allow = async (ask: () => Promise<boolean>) => {
    const revision = sessionState.revision;
    send({ type: "grant-started", revision });
    try {
      if (await ask()) send({ type: "granted", revision });
    } finally {
      send({ type: "grant-finished", revision });
    }
  };
  const sessionView = computerSession.view(sessionState, {
    hidden: tabHidden || appHidden,
    covered: Boolean(screen),
    allowAccess:
      allowAccess === undefined
        ? undefined
        : () => {
            void allow(allowAccess);
          },
  });
  const state = sessionView.phase;
  const retrying = sessionView.retrying;
  const failure = sessionView.failure;
  const failureShown = sessionView.showMessage;
  // Unrelated terminal updates must not reset LoadingState's wait timer.
  const progressHeading = useMemo(
    () => (
      <span role="heading" aria-level={2}>
        {failure.title}
      </span>
    ),
    [failure.title],
  );
  const connection = sessionView.connection;
  const sessionComputerId = sessionState.computerId;
  const retryNow = () => {
    send({ type: "retry", revision: sessionState.revision });
    if (!terminalReady) setDisplayRetry((value) => value + 1);
  };
  useEffect(() => {
    onStatusChange?.({ name: computerName, state, information, retrying });
  }, [computerName, state, information, retrying, onStatusChange]);
  useEffect(() => {
    if (!sessionView.denied) return;
    return app.capabilities.subscribe(() => {
      if (app.lifecycle !== undefined && app.lifecycle.get() !== "connected")
        return;
      if (app.capabilities.has(computerTerminal))
        send({ type: "granted", revision: sessionState.revision });
    });
  }, [sessionView.denied, sessionState.revision, app]);
  const claimed = sessionView.where === "panel";
  useEffect(() => {
    setFailureOnScreen("terminal", claimed);
    return () => {
      setFailureOnScreen("terminal", false);
    };
  }, [claimed]);
  useEffect(() => {
    if (sessionState.recovered > 0) forgetComputerStates();
  }, [sessionState.recovered]);
  useEffect(() => {
    if (sessionView.retryAfterMs === null) return;
    const revision = sessionState.revision;
    const timer = setTimeout(() => {
      send({ type: "retry", revision, automatic: true });
    }, sessionView.retryAfterMs);
    return () => {
      clearTimeout(timer);
    };
  }, [sessionView.retryAfterMs, sessionState.revision]);
  useEffect(() => {
    if (!terminalReady || !onTerminalReady) return;
    // Resolve the current terminal on every operation: theme/width changes
    // replace Ghostty while this panel and the caller's handle stay mounted.
    const current = () => {
      const terminal = terminalRef.current;
      if (!terminal) throw new Error("Shed terminal is no longer mounted");
      return terminal;
    };
    filmHandleRef.current ??= {
      write: (bytes, callback) => {
        current().write(bytes, callback);
      },
      reset: () => {
        const terminal = current();
        terminal.reset();
        // Ghostty can reuse WASM storage; a seek must also clear stale cells.
        terminal.write("\x1b[2J\x1b[3J\x1b[H");
      },
      resize: (cols, rows) => {
        current().resize(cols, rows);
      },
      paint: () =>
        Promise.resolve().then(() => {
          const terminal = current();
          const { renderer, wasmTerm } = terminal;
          if (!renderer || !wasmTerm)
            throw new Error("Shed terminal renderer is unavailable");
          // Ghostty 0.4 writes synchronously but only schedules its write callback.
          // Its declared onRender event is never emitted. Use the public renderer
          // to finish drawing now rather than guessing how many RAFs to wait.
          renderer.render(wasmTerm, true, terminal.getViewportY(), terminal);
        }),
    };
    onTerminalReady(filmHandleRef.current);
  }, [terminalReady, onTerminalReady]);

  const lightRef = useRef(light);
  lightRef.current = light;
  const lightInputRef = useRef<LightInput | null>(null);
  const control = useRef(false);
  const [controlActive, setControlActive] = useState(false);
  const sendKey = useCallback((key: string, text: string, ctrl = false) => {
    control.current = false;
    setControlActive(false);
    const handled = lightInputRef.current?.key({
      key,
      ctrlKey: ctrl,
      altKey: false,
      metaKey: false,
      shiftKey: false,
      isComposing: false,
    });
    if (!handled) {
      const bytes =
        ctrl && /^[a-z]$/i.test(key)
          ? String.fromCharCode(key.toUpperCase().charCodeAt(0) - 64)
          : text;
      if (!lightInputRef.current?.input(bytes)) {
        void writerRef.current
          ?.write(new TextEncoder().encode(bytes))
          .catch((cause: unknown) => {
            reportCatchFailure("Could not send terminal input", cause);
          });
      }
    }
    terminalRef.current?.focus();
  }, []);
  const [view, setView] = useState<LightView>(IDLE_VIEW);
  // Rows keep their ids as the log is capped, so assistive technology hears
  // only appended rows, never a re-render of every row.
  const [logRows, setLogRows] = useState<
    readonly Readonly<{ id: number; text: string }>[]
  >([]);
  const nextLogId = useRef(0);
  const hasLight = light !== undefined;

  const writeOutput = useCallback((bytes: Uint8Array) => {
    outputHistory.current.push(bytes);
    outputHistoryBytes.current += bytes.byteLength;
    while (
      outputHistoryBytes.current > MAX_THEME_REPLAY_BYTES &&
      outputHistory.current.length > 1
    ) {
      const oldest = outputHistory.current.shift();
      outputHistoryBytes.current -= oldest?.byteLength ?? 0;
    }
    terminalRef.current?.write(bytes);
  }, []);

  // The PTY outlives a Ghostty renderer swap on theme changes. Replay the
  // bounded output tail into the new palette without reconnecting the session.
  useEffect(() => {
    let alive = true;
    let focusFrame = 0;
    let resizeObserver: ResizeObserver | undefined;
    let unsubscribeTheme: (() => void) | undefined;
    let rebuild: ((size: TerminalSize) => void) | undefined;

    const resize = () => {
      const terminal = terminalRef.current;
      const fit = fitRef.current;
      const pane = paneRef.current;
      const terminalHost = hostRef.current;
      // ghostty-web 0.4.0 compares integer canvas dimensions to unrounded
      // physical sizes on every draw (coder/ghostty-web#198). Its Terminal
      // does not forward RendererOptions.devicePixelRatio. Keep the pinned
      // renderer at a whole backing scale; CSS sizing and input stay unchanged.
      // Reflect isolates the workaround for that upstream-private field here.
      // A collapsed pane still owns a render loop, so normalize before fitting.
      if (alive && terminal?.renderer) {
        Reflect.set(
          terminal.renderer,
          "devicePixelRatio",
          Math.ceil(window.devicePixelRatio),
        );
      }
      if (
        !alive ||
        !terminal ||
        !fit ||
        !pane ||
        !terminalHost ||
        pane.clientWidth === 0 ||
        pane.clientHeight === 0
      )
        return;
      // A nonzero pane may still consist entirely of borders and padding.
      const style = getComputedStyle(terminalHost);
      const horizontalPadding =
        parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
      const verticalPadding =
        parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
      if (
        terminalHost.clientWidth <= horizontalPadding ||
        terminalHost.clientHeight <= verticalPadding
      )
        return;
      // FitAddon's fit() drops changes during its 50ms resize guard. Use its
      // public measurements so the observer always applies the latest layout.
      const dimensions = fit.proposeDimensions();
      if (!dimensions) return;
      if (
        terminal.cols !== dimensions.cols ||
        terminal.rows !== dimensions.rows
      ) {
        // Ghostty 0.4.0 fills a written grid with stale WASM cells when its
        // columns grow and reflows them when they shrink. Rebuild a terminal
        // that holds output at the new width from its bounded history instead.
        // A rows-only change (a soft keyboard opening) resizes in place:
        // rebuilding replaces the input element and closes the keyboard.
        if (
          terminal.cols !== dimensions.cols &&
          outputHistoryBytes.current > 0 &&
          rebuild
        ) {
          rebuild(dimensions);
          return;
        }
        terminal.resize(dimensions.cols, dimensions.rows);
        lightInputRef.current?.setColumns(terminal.cols);
      }
      setTerminalReady(true);
      const session = sessionRef.current;
      if (!session) return;
      void session
        .resize({
          cols: Math.max(2, terminal.cols),
          rows: Math.max(2, terminal.rows),
        })
        .catch((cause: unknown) => {
          if (!alive) reportCaughtError(cause);
          else reportCatchFailure("The terminal operation failed", cause);
        });
    };
    const hide = () => terminalRef.current?.blur();
    const show = () => {
      cancelAnimationFrame(focusFrame);
      focusFrame = requestAnimationFrame(() => {
        if (!alive || document.visibilityState !== "visible") return;
        resize();
        terminalRef.current?.focus();
      });
    };
    const syncVisibility = () => {
      if (document.visibilityState === "hidden") hide();
      else show();
    };

    const host = hostRef.current;
    const pane = paneRef.current;
    if (!host || !pane) return;
    // Soft keyboards (Android Gboard) send Backspace and some insertions as
    // keyCode 229 without a composition, which Ghostty ignores. They arrive
    // here instead; a desktop key Ghostty handled never reaches this.
    const onBeforeInput = (event: InputEvent) => {
      if (event.isComposing) return;
      const light = lightInputRef.current;
      const send = (text: string) => {
        void writerRef.current
          ?.write(new TextEncoder().encode(text))
          .catch((cause: unknown) => {
            if (!alive) reportCaughtError(cause);
            else reportCatchFailure("The terminal operation failed", cause);
          });
      };
      const key = (name: string) =>
        light?.key({
          key: name,
          ctrlKey: false,
          altKey: false,
          metaKey: false,
          shiftKey: false,
          isComposing: false,
        }) ?? false;
      switch (event.inputType) {
        case "deleteContentBackward":
          event.preventDefault();
          if (!key("Backspace")) send("\x7f");
          break;
        case "insertLineBreak":
        case "insertParagraph":
          event.preventDefault();
          if (!key("Enter")) send("\r");
          break;
        case "insertText":
          if (!event.data) return;
          event.preventDefault();
          if (control.current) {
            sendKey(event.data, event.data, true);
            break;
          }
          if (!light?.input(event.data)) send(event.data);
          break;
        default:
          break;
      }
    };
    host.addEventListener("beforeinput", onBeforeInput);
    const themeRoot =
      host.closest<HTMLElement>("[data-theme]") ?? document.documentElement;
    // A theme can change the mono font, so read it for each new renderer.
    const terminalFont = () =>
      getComputedStyle(host).getPropertyValue("--font-mono") ||
      "Maple Mono, ui-monospace, monospace";
    void Promise.all([
      loadGhostty(),
      loadTerminalFont(TERMINAL_FONT_SIZE, terminalFont()),
    ])
      .then(([ghostty]) => {
        if (!alive) return;
        let activeTheme = getTheme(themeRoot) ?? "mocha";
        const createTerminal = (themeName: string, size?: TerminalSize) => {
          const replaced = terminalRef.current;
          const inUse =
            document.hasFocus() && host.contains(document.activeElement);
          replaced?.dispose();
          host.replaceChildren();
          // Ghostty fills whole cells. Match the Screen behind it so the
          // leftover fraction of a cell never looks like an extra right inset.
          const palette = terminalPalette(themeName);
          const well = getComputedStyle(themeRoot)
            .getPropertyValue("--color-base-100")
            .trim();
          const theme =
            palette && well.startsWith("#")
              ? { ...palette, background: well }
              : palette;
          const terminal = new Terminal({
            ghostty,
            cursorBlink: true,
            cursorStyle: "block",
            fontSize: TERMINAL_FONT_SIZE,
            fontFamily: terminalFont(),
            theme,
            ...size,
          });
          terminalRef.current = terminal;
          // Ghostty's open() calls focus(), which focuses at once and again on a
          // timer. A replacement for a terminal nobody was typing in opens
          // without it, so it leaves the keyboard in the window in use.
          const keepsFocusAway = replaced !== null && !inUse;
          if (keepsFocusAway) terminal.focus = () => undefined;
          terminal.open(host);
          if (keepsFocusAway) Reflect.deleteProperty(terminal, "focus");
          const fit = new FitAddon();
          terminal.loadAddon(fit);
          fitRef.current = fit;
          const encoder = new TextEncoder();
          terminal.onData((data) => {
            // In light mode the line discipline owns typed, pasted and IME text.
            if (lightInputRef.current?.input(data)) return;
            void writerRef.current
              ?.write(encoder.encode(data))
              .catch((cause: unknown) => {
                if (!alive) reportCaughtError(cause);
                else reportCatchFailure("The terminal operation failed", cause);
              });
          });
          terminal.attachCustomKeyEventHandler((event) => {
            if (
              control.current &&
              event.key.length === 1 &&
              !event.isComposing
            ) {
              sendKey(event.key, event.key, true);
              return true;
            }
            return lightInputRef.current?.key(event) ?? false;
          });
          // Ghostty may reuse WASM storage; clear it before replaying history.
          terminal.write("\x1b[2J\x1b[3J\x1b[H");
          for (const chunk of outputHistory.current) terminal.write(chunk);
          // The live prompt is never in the replay; draw it again.
          lightInputRef.current?.repaint(terminal.cols);
          // The host's padding can have dimensions while its pane is still
          // collapsed. Wait for the pane before fitting or opening the PTY.
          // Fitting last means a rebuild never touches this replaced terminal.
          void document.fonts.ready.then(resize);
          resize();
        };
        rebuild = (size) => {
          createTerminal(activeTheme, size);
        };
        createTerminal(activeTheme);
        unsubscribeTheme = subscribeTheme((name) => {
          if (name === activeTheme || !terminalPalette(name)) return;
          activeTheme = name;
          void loadTerminalFont(TERMINAL_FONT_SIZE, terminalFont())
            .then(() => {
              if (!alive || name !== activeTheme) return;
              const current = terminalRef.current;
              createTerminal(
                name,
                current
                  ? { cols: current.cols, rows: current.rows }
                  : undefined,
              );
            })
            .catch((cause: unknown) => {
              if (!alive) {
                reportCaughtError(cause);
                return;
              }
              reportCaughtError(cause);
              send({ type: "display-failed", computerId, cause });
            });
        }, themeRoot);
        resizeObserver = new ResizeObserver(resize);
        resizeObserver.observe(pane);
        document.addEventListener("visibilitychange", syncVisibility);
        window.addEventListener("blur", hide);
        window.addEventListener("focus", show);
      })
      .catch((cause: unknown) => {
        if (!alive) {
          reportCaughtError(cause);
          return;
        }
        reportCaughtError(cause);
        send({ type: "display-failed", computerId, cause });
      });

    return () => {
      alive = false;
      cancelAnimationFrame(focusFrame);
      host.removeEventListener("beforeinput", onBeforeInput);
      resizeObserver?.disconnect();
      unsubscribeTheme?.();
      document.removeEventListener("visibilitychange", syncVisibility);
      window.removeEventListener("blur", hide);
      window.removeEventListener("focus", show);
      void sessionRef.current?.close().catch((cause: unknown) => {
        reportCaughtError(cause);
        return undefined;
      });
      try {
        terminalRef.current?.dispose();
      } catch (cause) {
        reportCaughtError(cause);

        // Terminal disposal is best effort during iframe teardown.
      }
      terminalRef.current = null;
      fitRef.current = null;
    };
  }, [displayRetry, sendKey]);

  // The machine owns admission and attempts; this effect only owns handles.
  useEffect(() => {
    if (
      !terminalReady ||
      connection === null ||
      sessionComputerId !== computerId
    )
      return;
    const revision = connection;
    send({ type: "connecting", revision });
    let alive = true;
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    let writer: WritableStreamDefaultWriter<Uint8Array> | undefined;
    let session: TerminalSession | undefined;
    let connecting: Promise<void> | null = null;
    let lightController: LightController | null = null;
    let lightInput: LightInput | null = null;
    const controller = new AbortController();
    const encoder = new TextEncoder();
    setComputerName(null);
    setInformation(null);
    setView(IDLE_VIEW);
    setLogRows([]);

    const openSession = async (): Promise<TerminalSession | null> => {
      const terminal = terminalRef.current;
      if (!terminal) return null;
      const opened = await openComputerTerminal(
        app.capabilities,
        {
          cols: Math.max(2, terminal.cols),
          rows: Math.max(2, terminal.rows),
        },
        { signal: controller.signal, session: SHELL_PANE },
      );
      if (!alive) {
        await opened.close();
        return null;
      }
      return opened;
    };
    const attach = (opened: TerminalSession) => {
      session = opened;
      sessionRef.current = opened;
      reader = opened.output.getReader();
      writer = opened.input.getWriter();
      writerRef.current = writer;
      lightController?.setSessionOpen(true);
      return reader;
    };
    const detach = () => {
      if (writerRef.current === writer) writerRef.current = null;
      writer?.releaseLock();
      writer = undefined;
      if (sessionRef.current === session) sessionRef.current = null;
      const closing = session;
      session = undefined;
      void closing?.close().catch((cause: unknown) => {
        reportCaughtError(cause);
        return undefined;
      });
    };
    // With the light shell in front, PTY bytes go to its controller, which
    // holds them until a full command takes over. Without it they go straight
    // to the screen.
    const pump = async (
      opened: TerminalSession,
      activeReader: ReadableStreamDefaultReader<Uint8Array>,
    ) => {
      try {
        for (;;) {
          const next = await activeReader.read();
          if (controller.signal.aborted || next.done) break;
          const chunk = next.value.slice();
          if (lightController) lightController.output(chunk);
          else writeOutput(chunk);
        }
      } catch (cause) {
        if (controller.signal.aborted) {
          reportCaughtError(cause);
          return;
        }
        reportCaughtError(cause);
        send({ type: "failed", revision, cause });
        return;
      } finally {
        if (reader === activeReader) reader = undefined;
        activeReader.releaseLock();
      }
      if (controller.signal.aborted || sessionRef.current !== opened) return;
      detach();
      if (lightController) lightController.ptyEnded();
      else send({ type: "closed", revision });
    };
    // A full command, or the shell ending, needs a session again. No banner,
    // no reset: the light scrollback stays where it is.
    const connect = () => {
      if (sessionRef.current) return Promise.resolve();
      connecting ??= (async () => {
        const opened = await openSession();
        if (!opened) return;
        void pump(opened, attach(opened));
      })().finally(() => {
        connecting = null;
      });
      return connecting;
    };

    const start = async () => {
      const terminal = terminalRef.current;
      if (!terminal) return;
      outputHistory.current = [];
      outputHistoryBytes.current = 0;
      terminal.reset();
      terminal.write("\x1b[2J\x1b[3J\x1b[H");
      writeOutput(encoder.encode(renderConnecting(computerId)));
      try {
        const opened = await openSession();
        if (!opened) return;
        // Replace the transient connecting row before any buffered PTY bytes.
        // The history includes the welcome, so theme swaps replay it once.
        outputHistory.current = [];
        outputHistoryBytes.current = 0;
        terminalRef.current?.reset();
        terminalRef.current?.write("\x1b[2J\x1b[3J\x1b[H");
        const cols = Math.max(2, terminalRef.current?.cols ?? terminal.cols);
        writeOutput(
          encoder.encode(
            renderWelcome({
              cols,
              information: opened.information,
              light: lightRef.current !== undefined,
            }),
          ),
        );
        if (lightRef.current) {
          const created = new LightController(
            {
              live: (text) => terminalRef.current?.write(text),
              commit: writeOutput,
              forget: () => {
                outputHistory.current = [];
                outputHistoryBytes.current = 0;
              },
              send: (text) => {
                const active = writerRef.current;
                return active
                  ? active.write(encoder.encode(text))
                  : Promise.reject(new Error("The full shell is not open"));
              },
              connect,
              runLight: (input, signal) => {
                const port = lightRef.current;
                return port
                  ? port.runLight(input, signal)
                  : Promise.reject(new Error("The light shell is unavailable"));
              },
              view: setView,
              log: (text) => {
                const added = text.split("\n").map((row) => ({
                  id: (nextLogId.current += 1),
                  text: row,
                }));
                setLogRows((rows) => [...rows, ...added].slice(-MAX_LOG_ROWS));
              },
            },
            { computerName: opened.information.computerName, columns: cols },
          );
          lightController = created;
          lightInput = {
            key: (event) => created.key(event),
            input: (data) => created.input(data),
            repaint: (columns) => {
              created.repaint(columns);
            },
            setColumns: (columns) => {
              created.setColumns(columns);
            },
            reopen: () => {
              created.reopen();
            },
          };
          lightInputRef.current = lightInput;
          // A shell already in use replays its own screen; show that instead.
          if (opened.information.resumed) created.resume();
          else created.start();
        }
        setComputerName(opened.information.computerName);
        setInformation(opened.information);
        if (opened.information.resumed)
          toast.info(
            opened.information.resumed.running
              ? "Your shell kept running while you were away."
              : "You're back in the same shell.",
            { id: "shell-resumed" },
          );
        const activeReader = attach(opened);
        send({ type: "opened", revision });
        await pump(opened, activeReader);
      } catch (cause) {
        if (controller.signal.aborted) {
          reportCaughtError(cause);
          return;
        }
        reportCaughtError(cause);
        send({ type: "failed", revision, cause });
      }
    };
    void start();

    return () => {
      alive = false;
      controller.abort();
      lightController?.dispose();
      if (lightInputRef.current === lightInput) lightInputRef.current = null;
      void reader?.cancel().catch((cause: unknown) => {
        reportCaughtError(cause);
        return undefined;
      });
      if (writerRef.current === writer) writerRef.current = null;
      writer?.releaseLock();
      if (sessionRef.current === session) sessionRef.current = null;
      void session?.close().catch((cause: unknown) => {
        reportCaughtError(cause);
        return undefined;
      });
    };
  }, [
    app,
    computerId,
    connection,
    terminalReady,
    writeOutput,
    sessionComputerId,
  ]);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (screen) terminalRef.current?.blur();
      else {
        terminalRef.current?.focus();
      }
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [Boolean(screen)]);

  const handledCommand = useRef<number | null>(null);
  useEffect(() => {
    if (!commandRequest || handledCommand.current === commandRequest.id) return;
    handledCommand.current = commandRequest.id;
    if (
      !hasLight ||
      view.phase !== "idle" ||
      state !== "open" ||
      writerRef.current === null ||
      lightInputRef.current === null
    ) {
      const command = commandRequest.command;
      toast.info(`Run ${command} in the terminal.`, {
        action: {
          label: "Copy command",
          onClick: () => {
            void navigator.clipboard
              .writeText(command)
              .catch((cause: unknown) => {
                reportCatchFailure("Could not copy the command", cause);
              });
          },
        },
      });
      return;
    }
    sendKey("e", "\x05", true);
    sendKey("u", "\x15", true);
    // Only the light shell's own idle prompt can safely accept input.
    // Escalate so the directory change persists in the PTY.
    lightInputRef.current.input(`full ${commandRequest.command}`);
    sendKey("Enter", "\r");
  }, [commandRequest, state, view.phase, hasLight, sendKey]);

  const lightPhase = view.phase === "idle" ? "light" : view.phase;
  // Exiting the light prompt leaves committed output on the screen. Only a
  // replacement screen hides it; the recovery keycap does not clear history.
  const terminalCovered = Boolean(screen) || failureShown || state === "closed";
  return (
    <div
      className="relative flex min-h-0 min-w-0 flex-1 flex-col"
      data-shell-state={hasLight ? lightPhase : undefined}
      data-route={hasLight ? view.route : undefined}
    >
      <div
        aria-label="Terminal keys"
        className="hidden shrink-0 items-center gap-xs px-sm py-xs max-sm:flex"
      >
        <KeycapButton
          density="compact"
          label="Ctrl"
          className="shed-terminal-control"
          pressed={controlActive}
          disabled={state !== "open"}
          onPointerDown={(event) => {
            event.preventDefault();
          }}
          onClick={() => {
            control.current = !control.current;
            setControlActive(control.current);
            terminalRef.current?.focus();
          }}
        />
        {(
          [
            ["Tab", "Tab", "\t"],
            ["Esc", "Escape", "\x1b"],
            ["↑", "ArrowUp", "\x1b[A"],
            ["↓", "ArrowDown", "\x1b[B"],
            ["|", "|", "|"],
            ["~", "~", "~"],
          ] as const
        ).map(([label, key, text]) => (
          <KeycapButton
            key={key}
            density="compact"
            label={label}
            aria-label={`Terminal ${key}`}
            disabled={state !== "open"}
            onPointerDown={(event) => {
              event.preventDefault();
            }}
            onClick={() => {
              sendKey(key, text, control.current);
            }}
          />
        ))}
      </div>
      <Screen className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
        <div ref={paneRef} className="relative min-h-0 flex-1 overflow-hidden">
          <div
            ref={hostRef}
            className={`terminal-host absolute inset-0 overflow-hidden px-[var(--shed-edge,0.5rem)] pt-1 pb-0.5${terminalCovered ? " opacity-0" : ""}`}
            aria-hidden={terminalCovered ? true : undefined}
          />
          {screen ? (
            <div className="absolute inset-0 flex flex-col">{screen}</div>
          ) : null}
          {hasLight && !screen && view.busy ? (
            <div className="pointer-events-none absolute right-3 bottom-2">
              <Loader
                data-shell-busy="true"
                size="sm"
                tone="primary"
                label="Running command"
              />
            </div>
          ) : null}
          {hasLight && !screen && view.phase === "closed" ? (
            <div className="absolute inset-0 grid place-items-center">
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  lightInputRef.current?.reopen();
                  terminalRef.current?.focus();
                }}
              >
                Reopen shell
              </Button>
            </div>
          ) : null}
          {failureShown ? (
            <div className="absolute inset-0 flex overflow-auto">
              {failure.progress ? (
                <LoadingState
                  className="self-start px-xl py-sm"
                  message={progressHeading}
                  detail={failure.description}
                  size="sm"
                  framed={false}
                />
              ) : (
                <EmptyState
                  variant="list"
                  title={failure.title}
                  description={failure.description}
                  actions={
                    <div className="flex flex-wrap justify-center gap-sm">
                      {failure.manualRetry || failure.autoRetry ? (
                        <Button
                          size="sm"
                          variant="outline"
                          loading={retrying}
                          onClick={retryNow}
                        >
                          {sessionView.retryLabel}
                        </Button>
                      ) : null}
                      {failure.action ? (
                        <Button
                          size="sm"
                          variant="outline"
                          loading={failure.action.pending}
                          onClick={failure.action.run}
                        >
                          {failure.action.label}
                        </Button>
                      ) : null}
                      {openRuntimeSetup && failure.manualRetry ? (
                        <Button
                          size="sm"
                          variant="outline"
                          loading={setupWaiting}
                          onClick={() => {
                            setSetupWaiting(true);
                            void openRuntimeSetup().then(
                              (outcome) => {
                                setSetupWaiting(false);
                                if (outcome === "unavailable")
                                  toast.info(
                                    "Open Settings → Computers from the desktop menu.",
                                  );
                              },
                              (cause: unknown) => {
                                setSetupWaiting(false);
                                reportCatchFailure(
                                  "Could not open Computer settings",
                                  cause,
                                );
                              },
                            );
                          }}
                        >
                          Open settings
                        </Button>
                      ) : null}
                    </div>
                  }
                />
              )}
            </div>
          ) : !screen && state === "closed" ? (
            <div className="absolute inset-0 grid content-center justify-items-center gap-sm p-md text-center">
              <p className="m-0 text-sm">Terminal session ended.</p>
              {terminalReady ? (
                <Button
                  className="terminal-reopen"
                  size="sm"
                  variant="outline"
                  onClick={retryNow}
                >
                  Reopen terminal
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>
      </Screen>
      {hasLight ? (
        <>
          {/* The canvas has no text. These carry the committed rows and the
              route to assistive technology. */}
          <div role="log" aria-label="Shell output" className="sr-only">
            {logRows.map((row) => (
              <div key={row.id}>{row.text}</div>
            ))}
          </div>
          <div role="status" aria-live="polite" className="sr-only">
            {view.routeLabel}
          </div>
        </>
      ) : null}
    </div>
  );
}
