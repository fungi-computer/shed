import {
  registerCatalog,
  type AppRoot,
  type AppView,
  type AppHeaderCommand,
  type AppStatusItem,
} from "@fungi.computer/agar";
import { useHostNavigation, useWindowStatus } from "@fungi.computer/agar/react";
import { terminalCommand } from "../commands.js";
import type { ComputerRuntimeState } from "@fungi.computer/agar/computer";
import { computerUnsavedCountSentence } from "@fungi.computer/agar/computer-contracts";
import type { SigilName } from "@fungi.computer/sigils/names";
import { ResizeHandle } from "@fungi.computer/caps/components/resize-handle";
import { toast } from "@fungi.computer/caps/components/toaster";
import { cn } from "@fungi.computer/caps/lib/cn";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from "react";
import { ComputerDetails } from "./computer-menu.js";
import { computerStateTone, computerStateWord } from "./computer-state.js";
import { formatDuration } from "./computer-model.js";
import { reportCatchFailure } from "../failure.js";

/** One retained content view; the host owns its navigation control. */
export type ComputerPageTab = Readonly<{
  id: string;
  label: string;
  count?: number | undefined;
  content: ReactNode;
}>;
export type ComputerPageCommand = AppHeaderCommand &
  Readonly<{ run: () => void }>;
export type ComputerPageProps = {
  app: Pick<AppRoot, "window" | "ui" | "commands"> | null;
  computerId: string;
  name: string;
  runtime: ComputerRuntimeState | null;
  facts: readonly { label: string; value: string }[];
  cost?: string | null | undefined;
  uptime?: number | null | undefined;
  /** Present while this window keeps a billed Computer awake. */
  openCost?:
    | Readonly<{
        hourly: string;
        stopping: boolean;
        stop: (() => void) | undefined;
      }>
    | undefined;
  power?:
    | Readonly<{
        on: boolean;
        pending: boolean;
        label: string;
        onChange: (on: boolean) => void;
      }>
    | undefined;
  asleep?: ReactNode;
  action?: ComputerPageCommand | undefined;
  internet?:
    Readonly<{ on: boolean; onChange: (on: boolean) => void }> | undefined;
  onNewComputer?: (() => void) | undefined;
  tabs: readonly ComputerPageTab[];
  /** The view the member picked, or null before they pick one. */
  tab: string | null;
  /** The view a wide window rests on; a narrow one rests on the terminal. */
  resting?: string | undefined;
  onTabChange: (tab: string) => void;
  terminal?: ReactNode;
  terminalLabel?: string;
  terminalRequest?: number | undefined;
};

// Layout follows the window, not the desktop viewport. On narrow windows
// the terminal is a view; wide windows retain the resizable terminal drawer.
const NARROW_WIDTH = 672;
/** Under this, the footer's unsaved-files readout keeps to its count. */
const UNSAVED_LINE_WIDTH = 1000;
const MIN_PANE = 120;
const icons = new Map<string, SigilName>([
  ["preview", "browser"],
  ["terminal", "run"],
  ["processes", "list"],
  ["ports", "connected"],
  ["files", "read"],
  ["usage", "schedule"],
]);
type Command = { command: AppHeaderCommand; run: () => void };

/** Publish one host bar; content views and the terminal keep their mounted state. */
export function ComputerPage({
  app,
  computerId,
  name,
  runtime,
  facts,
  cost,
  uptime,
  openCost,
  power,
  asleep,
  action,
  internet,
  onNewComputer,
  tabs,
  tab,
  resting = "terminal",
  onTabChange,
  terminal,
  terminalLabel = "Terminal",
  terminalRequest,
}: ComputerPageProps) {
  const page = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number | null>(null);
  const [bodyHeight, setBodyHeight] = useState(0);
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [showingDetails, setShowingDetails] = useState(false);
  const [split, setSplit] = useState<number | null>(null);
  useLayoutEffect(() => {
    const element = page.current;
    const content = body.current;
    if (!element || !content) return;
    const measure = () => {
      if (element.clientWidth > 0) setWidth(element.clientWidth);
      if (content.clientHeight > 0) setBodyHeight(content.clientHeight);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    observer.observe(content);
    return () => {
      observer.disconnect();
    };
  }, []);
  const narrow = width !== null && width < NARROW_WIDTH;
  const hasTerminal = terminal !== undefined;
  const handledTerminalRequest = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (
      terminalRequest === undefined ||
      terminalRequest === handledTerminalRequest.current ||
      width === null
    )
      return;
    handledTerminalRequest.current = terminalRequest;
    setDrawerOpen(true);
    if (narrow) onTabChange("terminal");
  }, [terminalRequest, width, narrow, onTabChange]);
  const shownTabs: readonly Pick<ComputerPageTab, "id" | "label" | "count">[] =
    hasTerminal ? [{ id: "terminal", label: terminalLabel }, ...tabs] : tabs;
  const rest = hasTerminal && narrow ? "terminal" : resting;
  const selected =
    [tab, rest].find((id) => shownTabs.some((item) => item.id === id)) ??
    shownTabs[0]?.id;
  const views: AppView[] = shownTabs.map((item) => {
    const view = {
      id: item.id,
      label: item.label,
      icon: icons.get(item.id) ?? "computer",
    } satisfies AppView;
    return item.count === undefined ? view : { ...view, count: item.count };
  });
  const terminalTab = hasTerminal && selected === "terminal";
  // A drawer under another view; the terminal view is the terminal itself.
  const desktopTerminal = hasTerminal && !narrow && !terminalTab;
  const drawer = desktopTerminal && !asleep;
  const toggleDrawer = useCallback(() => {
    setDrawerOpen((open) => !open);
  }, []);
  const commands = app?.commands;
  useEffect(() => {
    if (!drawer || !commands) return;
    return registerCatalog(commands, [
      { ...terminalCommand, handler: toggleDrawer },
    ]);
  }, [commands, drawer, toggleDrawer]);
  const details = facts;
  const primary: Command[] = [];
  const menu: Command[] = [];
  if (action) {
    const { run, ...command } = action;
    primary.push({ command, run });
  }
  if (power)
    primary.push({
      command: {
        id: runtime?.state === "running" ? "stop-computer" : "wake-computer",
        statusTone: runtime ? computerStateTone(runtime) : "neutral",
        label:
          runtime?.state === "start_failed"
            ? "Start again"
            : runtime?.state === "queued"
              ? "Queued"
              : power.pending
                ? runtime?.state === "running"
                  ? "Stopping…"
                  : "Starting…"
                : power.on
                  ? "Stop"
                  : "Wake",
        disabled: power.pending,
        hint: runtime
          ? `${computerStateWord(runtime)} · ${power.label}`
          : power.label,
      },
      run: () => {
        power.onChange(!power.on);
      },
    });
  if (onNewComputer)
    menu.push({
      command: { id: "new-computer", label: "New Computer" },
      run: onNewComputer,
    });
  if (details.length)
    menu.push({
      command: { id: "details", label: "Details" },
      run: () => {
        setShowingDetails(true);
      },
    });
  if (
    runtime !== null ||
    details.length ||
    internet ||
    (narrow && onNewComputer)
  )
    menu.push({
      command: { id: "copy-id", label: "Copy id" },
      run: () => {
        void navigator.clipboard.writeText(computerId).then(
          () => {
            toast.success("Copied the Computer id", {
              id: "computer-id-copied",
            });
          },
          (cause: unknown) => {
            reportCatchFailure("Could not copy the id", cause);
          },
        );
      },
    });
  if (internet)
    menu.push({
      command: {
        id: "internet",
        label: internet.on ? "Turn internet off" : "Turn internet on",
      },
      run: () => {
        internet.onChange(!internet.on);
      },
    });
  useHostNavigation(app?.window.navigation, {
    canGoBack: false,
    canGoForward: false,
    onBack: () => false,
    onForward: () => false,
    views,
    view: selected,
    onView: (id) => {
      if (shownTabs.some((item) => item.id === id)) onTabChange(id);
    },
    primary: primary.map((item) => item.command),
    menu: menu.map((item) => item.command),
    status:
      primary.length === 0 && runtime
        ? [
            {
              id: "runtime",
              label: computerStateWord(runtime),
              tone: computerStateTone(runtime),
            },
          ]
        : [],
    onAction: (id) => {
      const entry = [...primary, ...menu].find(
        (item) => item.command.id === id,
      );
      if (entry && !entry.command.disabled) entry.run();
    },
  });
  const readouts: AppStatusItem[] = [];
  // A toast goes away; these files are still lost when the Computer sleeps.
  const unsaved =
    runtime?.state === "running" ? runtime.unsavedFiles : undefined;
  if (unsaved)
    readouts.push({
      id: "unsaved-files",
      kind: "text",
      tone: "warning",
      // The bar cuts other readouts, never this one, so it shortens itself.
      text: computerUnsavedCountSentence(
        unsaved,
        width !== null && width < UNSAVED_LINE_WIDTH ? "short" : "line",
      ),
    });
  if (openCost)
    readouts.push(
      {
        id: "open-cost",
        kind: "text",
        // A narrow bar would cut the longer line off before the price.
        text: narrow
          ? `Running · ${openCost.hourly}`
          : `Running · ${openCost.hourly} while Shed is open`,
      },
      {
        id: "open-stop",
        kind: "button",
        text: "Stop",
        disabled: openCost.stopping,
      },
    );
  // A narrow bar shrinks every readout together, which would cut the price off.
  if (!(openCost && narrow))
    readouts.push(
      { id: "cost", kind: "text", text: cost ?? "—" },
      {
        id: "uptime",
        kind: "text",
        text: uptime == null ? "up —" : `up ${formatDuration(uptime)}`,
      },
    );
  if (desktopTerminal)
    readouts.push(
      asleep
        ? {
            id: "terminal",
            kind: "button",
            text: terminalLabel,
            disabled: true,
          }
        : {
            id: "terminal",
            kind: "toggle",
            text: terminalLabel,
            pressed: drawerOpen,
          },
    );
  useWindowStatus(app, readouts, ({ itemId }) => {
    if (itemId === "open-stop") {
      openCost?.stop?.();
      return true;
    }
    if (itemId !== "terminal" || !drawer) return false;
    toggleDrawer();
    return true;
  });
  const available = Math.max(bodyHeight, 0);
  const paneHeight = Math.min(
    Math.max(split ?? Math.round(bodyHeight * 0.6), MIN_PANE),
    Math.max(available - MIN_PANE, MIN_PANE),
  );
  const drag = useRef<{ y: number; height: number } | null>(null);
  const startDrag = (event: PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { y: event.clientY, height: paneHeight };
  };
  const moveDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current)
      setSplit(drag.current.height + event.clientY - drag.current.y);
  };
  const endDrag = () => {
    drag.current = null;
  };
  const current = tabs.find((item) => item.id === selected);
  return (
    <>
      <div
        ref={page}
        className="flex h-full min-h-0 w-full bg-base-100 font-sans text-sm text-base-content"
        data-computer-page={computerId}
        data-layout={narrow ? "narrow" : "wide"}
      >
        <main
          className="flex min-h-0 min-w-0 flex-1 flex-col"
          aria-label={name}
        >
          <div ref={body} className="relative flex min-h-0 flex-1 flex-col">
            <div
              className={cn("contents", asleep && "invisible")}
              {...(asleep ? { inert: "", "aria-hidden": true } : {})}
            >
              <div
                hidden={terminalTab}
                className={cn(
                  "flex min-h-0 flex-col",
                  drawer && drawerOpen ? "shrink-0" : "flex-1",
                )}
                style={
                  drawer && drawerOpen ? { height: paneHeight } : undefined
                }
              >
                {/* Every tab stays mounted so a draft, a log scroll or the
                preview's own page survives a look at another tab. */}
                {tabs.map((item) => (
                  <section
                    key={item.id}
                    role="region"
                    aria-label={item.label}
                    hidden={item.id !== current?.id}
                    className="min-h-0 flex-1 overflow-auto"
                  >
                    {item.content}
                  </section>
                ))}
              </div>
              {hasTerminal ? (
                <section
                  aria-label={terminalLabel}
                  hidden={Boolean(asleep) || (narrow && !terminalTab)}
                  className={cn(
                    "flex min-h-0 flex-col",
                    !drawer || drawerOpen ? "flex-1" : "shrink-0",
                  )}
                >
                  {!drawer || !drawerOpen ? null : (
                    <ResizeHandle
                      aria-label="Preview and terminal size"
                      orientation="horizontal"
                      variant="notch"
                      density="compact"
                      className="shrink-0 self-center"
                      value={paneHeight}
                      min={MIN_PANE}
                      max={Math.max(available - MIN_PANE, MIN_PANE)}
                      onValueChange={setSplit}
                      onDoubleClick={() => {
                        setSplit(null);
                      }}
                      onPointerDown={startDrag}
                      onPointerMove={moveDrag}
                      onPointerUp={endDrag}
                      onPointerCancel={endDrag}
                    />
                  )}
                  {/* The terminal sits flush under the divider: no frame of its
                  own. The shared footer folds it away. */}
                  <div
                    data-terminal-frame
                    className={cn(
                      "flex min-h-0 flex-col overflow-hidden px-xl pb-sm [--shed-edge:0.5rem]",
                      (!drawer || drawerOpen) && "flex-1",
                    )}
                  >
                    <div
                      className="flex min-h-0 flex-1"
                      hidden={drawer && !drawerOpen}
                    >
                      {/* The card over the page says why; the terminal's
                            own card would say it twice. Its well stays. */}
                      <div
                        className={cn(
                          "flex min-h-0 min-w-0 flex-1",
                          asleep && "invisible",
                        )}
                      >
                        {terminal}
                      </div>
                    </div>
                  </div>
                </section>
              ) : null}
            </div>
            {asleep ? (
              <div
                className="absolute inset-0 z-10 grid place-items-center bg-base-100/80 p-lg"
                data-asleep
              >
                {asleep}
              </div>
            ) : null}
          </div>
        </main>
      </div>
      {details.length ? (
        <ComputerDetails
          name={name}
          facts={details}
          open={showingDetails}
          onOpenChange={setShowingDetails}
        />
      ) : null}
    </>
  );
}
