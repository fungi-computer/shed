import type { ComputerRuntimeState } from "@fungi.computer/agar/computer";
import { Button } from "@fungi.computer/caps/components/button";
import { Keycap } from "@fungi.computer/caps/components/keycap";
import { ResizeHandle } from "@fungi.computer/caps/components/resize-handle";
import {
  Tabs,
  TabsList,
  TabsTrigger,
} from "@fungi.computer/caps/components/tabs";
import { cn } from "@fungi.computer/caps/lib/cn";
import { Loader } from "@fungi.computer/caps/components/loader";
import { Switch } from "@fungi.computer/caps/components/switch";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@fungi.computer/caps/components/tooltip";
import {
  AppWindow,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Cpu,
  Folder,
  Gauge,
  Monitor,
  Plug,
  Plus,
  Square,
  type LucideIcon,
} from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from "react";
import { ComputerMenu, type ComputerMenuActions } from "./computer-menu.js";
import { ComputerState } from "./computer-state.js";

/** One Computer page tab. A count is a plain muted number, never a pill. */
export type ComputerPageTab = Readonly<{
  id: string;
  label: string;
  count?: number | undefined;
  content: ReactNode;
}>;

/** Whether the menu holds anything beyond Copy id. */
function hasMenuActions(menu: ComputerMenuActions): boolean {
  return Boolean(
    menu.details ??
    menu.onFiles ??
    menu.onUsage ??
    menu.onOpen ??
    menu.onNewComputer ??
    menu.onStop ??
    menu.keepAwake ??
    menu.internet ??
    menu.onDelete,
  );
}

/** Below this width the page is a phone column: segmented tabs, terminal as a tab. */
const NARROW_WIDTH = 672;
const COLLAPSED_BAR = 32;
const MIN_PANE = 120;

export type ComputerPageProps = {
  computerId: string;
  name: string;
  /** The host's runtime state; null where the host does not report one. */
  runtime: ComputerRuntimeState | null;
  stateDetail?: string | null | undefined;
  /** Size, capacity and where it runs: the menu's Details, never inline. */
  facts: readonly (string | null | undefined | false)[];
  /** Live cost beside the name ("$0.41 today", else "$0.03/h"); in Details on a phone. */
  cost?: string | null | undefined;
  /** The power switch: on while running, off while asleep; it wakes and stops. */
  power?:
    | Readonly<{
        on: boolean;
        pending: boolean;
        label: string;
        onChange: (on: boolean) => void;
      }>
    | undefined;
  /** The calm card over a dimmed body while the Computer is not running. */
  asleep?: ReactNode;
  /** Any other header button (Allow details, Start again). */
  action?: ReactNode;
  menu: ComputerMenuActions;
  /** Where the host lets this member create Computers: a button, or a menu item on a phone. */
  onNewComputer?: (() => void) | undefined;
  tabs: readonly ComputerPageTab[];
  tab: string;
  onTabChange: (tab: string) => void;
  /**
   * The terminal, kept mounted under every tab as a drawer on a wide page and
   * as its own tab on a phone. Absent where the host has no terminal.
   */
  terminal?: ReactNode;
  terminalLabel?: string;
  terminalRequest?: number | undefined;
  /** The Computers rail, where the host lists the Team's Computers. */
  rail?: ReactNode;
  /** Back to the Computers list, where there is one to go back to. */
  onBack?: (() => void) | undefined;
};

/**
 * One Computer: a single strip (status dot, name, cost, power switch, menu),
 * an icon rail of views beside the content, and a terminal drawer below it. Shed draws no bar of its own; the host window
 * has those. Rows are at most 32px, and the preview and the terminal sit
 * flush, parted only by the divider.
 */
export function ComputerPage({
  computerId,
  name,
  runtime,
  stateDetail,
  facts,
  cost,
  power,
  asleep,
  action,
  menu,
  onNewComputer,
  tabs,
  tab,
  onTabChange,
  terminal,
  terminalLabel = "Terminal",
  terminalRequest,
  rail,
  onBack,
}: ComputerPageProps) {
  const page = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number | null>(null);
  const [bodyHeight, setBodyHeight] = useState(0);
  const [drawerOpen, setDrawerOpen] = useState(true);
  // The preview takes about 60% of the page until the person drags the split.
  const [split, setSplit] = useState<number | null>(null);
  useEffect(() => {
    const element = page.current;
    const content = body.current;
    if (!element || !content) return;
    const observer = new ResizeObserver(() => {
      // Split sizes are layout pixels, including inside a scaled film/window.
      // Visual bounds include transforms and can squeeze the terminal to zero.
      setWidth(element.clientWidth);
      setBodyHeight(content.clientHeight);
    });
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
  // With no tab to share the page, the terminal is the whole page.
  const solo = hasTerminal && tabs.length === 0;
  useEffect(() => {
    if (!hasTerminal || narrow || solo) return;
    const toggle = (event: KeyboardEvent) => {
      if (event.ctrlKey && event.key === "`") {
        event.preventDefault();
        setDrawerOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", toggle, { capture: true });
    return () => {
      window.removeEventListener("keydown", toggle, { capture: true });
    };
  }, [hasTerminal, narrow, solo]);
  const overflowFiles = narrow
    ? tabs.find((item) => item.id === "files")
    : undefined;
  const overflowUsage = narrow
    ? tabs.find((item) => item.id === "usage")
    : undefined;
  const visibleTabs = narrow
    ? tabs.filter((item) => item.id !== "files" && item.id !== "usage")
    : tabs;
  const details = [...(narrow ? [cost] : []), ...facts].filter(
    (fact): fact is string => typeof fact === "string" && fact !== "",
  );
  const pageMenu = {
    ...menu,
    details: details.length > 0 ? details : undefined,
    onNewComputer: narrow ? onNewComputer : undefined,
    onFiles: overflowFiles
      ? () => {
          onTabChange("files");
        }
      : undefined,
    onUsage: overflowUsage
      ? () => {
          onTabChange("usage");
        }
      : undefined,
  };
  const shownTabs: readonly ComputerPageTab[] =
    narrow && hasTerminal && !solo
      ? [
          ...visibleTabs.slice(0, 1),
          { id: "terminal", label: terminalLabel, content: null },
          ...visibleTabs.slice(1),
        ]
      : visibleTabs;
  const selected =
    overflowFiles?.id === tab ||
    overflowUsage?.id === tab ||
    shownTabs.some((item) => item.id === tab)
      ? tab
      : (shownTabs[0]?.id ?? tab);
  const terminalTab = solo || (narrow && selected === "terminal");
  const drawer = hasTerminal && !narrow && !solo;
  const available = Math.max(bodyHeight - COLLAPSED_BAR, 0);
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
    if (!drag.current) return;
    setSplit(drag.current.height + event.clientY - drag.current.y);
  };
  const endDrag = () => {
    drag.current = null;
  };
  const current = tabs.find((item) => item.id === selected);
  return (
    <div
      ref={page}
      className="flex h-full min-h-0 w-full bg-base-100 font-sans text-sm text-base-content"
      data-computer-page={computerId}
      data-layout={narrow ? "narrow" : "wide"}
    >
      {rail && !narrow ? (
        <nav
          aria-label="Computers"
          className="w-[200px] shrink-0 overflow-auto bg-base-200 px-sm py-lg"
        >
          {rail}
        </nav>
      ) : null}
      <main className="flex min-h-0 min-w-0 flex-1 flex-col" aria-label={name}>
        {/* One strip, at most 32px: status dot, name, live cost, the power
            switch and the menu. Specs live in the menu's Details. */}
        <header
          className={cn("flex shrink-0 pt-xs", narrow && "px-lg")}
          data-computer-header
        >
          <div
            className="flex h-8 min-w-0 flex-1 items-center"
            data-row="header"
          >
            {onBack ? (
              <button
                type="button"
                className="ml-sm flex shrink-0 items-center gap-2xs text-(--stipe-fg-muted) hover:text-base-content"
                onClick={onBack}
              >
                <ChevronLeft aria-hidden="true" className="size-4" />
                Computers
              </button>
            ) : null}
            {narrow || solo ? null : (
              <span className="grid w-10 shrink-0 place-items-center">
                <Monitor
                  aria-hidden="true"
                  className="size-4 text-(--stipe-fg-muted)"
                />
              </span>
            )}
            <div
              className={cn(
                "flex min-w-0 items-center gap-sm",
                !narrow && !solo ? "pl-xl" : "",
              )}
              data-cluster="identity"
            >
              {runtime ? (
                <ComputerState
                  runtime={runtime}
                  detail={stateDetail}
                  dotOnly
                  className="shrink-0"
                />
              ) : null}
              <h1 className="m-0 min-w-0 truncate text-sm font-semibold">
                {name}
              </h1>
              {cost && !narrow ? (
                <span
                  className="shrink-0 font-mono text-xs text-(--stipe-fg-muted)"
                  data-computer-price
                >
                  {cost}
                </span>
              ) : null}
            </div>
            <span className="flex-1" />
            <div
              className={cn(
                "flex shrink-0 items-center gap-sm",
                !narrow && "pr-xl",
              )}
              data-cluster="actions"
            >
              {power ? (
                <Tooltip side="bottom">
                  <TooltipTrigger asChild>
                    <span
                      className="flex items-center gap-xs"
                      data-computer-power
                      data-pending={power.pending}
                    >
                      {power.pending ? (
                        <Loader size="sm" tone="current" label={power.label} />
                      ) : null}
                      <Switch
                        aria-label={power.label}
                        checked={power.on}
                        disabled={power.pending}
                        onCheckedChange={power.onChange}
                      />
                    </span>
                  </TooltipTrigger>
                  <TooltipContent>{power.label}</TooltipContent>
                </Tooltip>
              ) : null}
              {action}
              {onNewComputer && !narrow ? (
                <Button size="sm" variant="outline" onClick={onNewComputer}>
                  <Plus aria-hidden="true" className="size-4" />
                  New Computer
                </Button>
              ) : null}
              {/* A host that reports no Computer state (a local Oyster) gives
                  Copy id nothing worth copying, so a menu holding only that
                  is left out at every width rather than a lone ⋯. */}
              {runtime === null && !hasMenuActions(pageMenu) ? null : (
                <ComputerMenu
                  computerId={computerId}
                  name={name}
                  actions={pageMenu}
                />
              )}
            </div>
          </div>
        </header>
        <div className="flex min-h-0 flex-1">
          {narrow || solo ? null : (
            <nav
              role="tablist"
              aria-label={`${name} views`}
              aria-orientation="vertical"
              data-row="tabs"
              className="flex w-10 shrink-0 flex-col items-center gap-2xs pt-xs"
              onKeyDown={(event) => {
                const step =
                  event.key === "ArrowDown"
                    ? 1
                    : event.key === "ArrowUp"
                      ? -1
                      : 0;
                if (step === 0) return;
                event.preventDefault();
                const index = shownTabs.findIndex(
                  (item) => item.id === selected,
                );
                const next =
                  shownTabs[
                    (index + step + shownTabs.length) % shownTabs.length
                  ];
                onTabChange(next.id);
              }}
            >
              {shownTabs.map((item) => (
                <RailTab
                  key={item.id}
                  item={item}
                  selected={item.id === selected}
                  onSelect={() => {
                    onTabChange(item.id);
                  }}
                />
              ))}
            </nav>
          )}
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            {solo || !narrow ? null : (
              <Tabs
                value={selected}
                onValueChange={onTabChange}
                className="shrink-0 px-lg"
              >
                <TabsList
                  variant="segmented"
                  aria-label={`${name} views`}
                  data-row="tabs"
                  className="h-8 text-sm [&>.tab]:h-7 [&>.tab]:min-h-0 [&>.tab]:text-sm"
                >
                  {shownTabs.map((item) => (
                    <TabsTrigger key={item.id} value={item.id}>
                      {item.label}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
            )}
            <div
              ref={body}
              className="relative flex min-h-0 flex-1 flex-col pt-xs"
            >
              <div
                className="contents"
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
                      role="tabpanel"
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
                    hidden={narrow && !terminalTab}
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
                  own. Its slim bar folds it away. */}
                    <div
                      data-terminal-frame
                      className={cn(
                        "flex min-h-0 flex-col overflow-hidden",
                        // The terminal's text starts on the page's left edge.
                        narrow ? "[--shed-edge:1rem]" : "[--shed-edge:1.5rem]",
                        (!drawer || drawerOpen) && "flex-1",
                      )}
                    >
                      {drawer ? (
                        <button
                          type="button"
                          aria-expanded={drawerOpen}
                          className={cn(
                            "flex h-8 shrink-0 items-center gap-sm px-xl text-left font-mono text-xs text-(--stipe-fg-muted) shed-terminal-bar",
                          )}
                          onClick={() => {
                            setDrawerOpen((open) => !open);
                          }}
                        >
                          <span className="min-w-0 flex-1 truncate">
                            {terminalLabel}
                          </span>
                          {drawerOpen ? (
                            <ChevronDown
                              aria-hidden="true"
                              className="size-4"
                            />
                          ) : (
                            <ChevronUp aria-hidden="true" className="size-4" />
                          )}
                          <Keycap
                            size="hint"
                            className="shrink-0 whitespace-nowrap"
                          >
                            Ctrl `
                          </Keycap>
                        </button>
                      ) : null}
                      <div
                        className={cn(
                          "flex min-h-0 flex-1",
                          solo
                            ? "bg-base-100"
                            : "bg-base-200 shed-terminal-well",
                        )}
                        hidden={drawer && !drawerOpen}
                      >
                        {/* The card over the page says why; the terminal's
                            own card would say it twice. Its bar and well stay. */}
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
          </div>
        </div>
      </main>
    </div>
  );
}

const railIcons = new Map<string, LucideIcon>([
  ["preview", AppWindow],
  ["processes", Cpu],
  ["ports", Plug],
  ["files", Folder],
  ["usage", Gauge],
]);

/** One view on the icon rail: the icon, a tooltip, a count where there is one. */
function RailTab({
  item,
  selected,
  onSelect,
}: {
  item: ComputerPageTab;
  selected: boolean;
  onSelect: () => void;
}) {
  const Icon = railIcons.get(item.id) ?? Square;
  return (
    <Tooltip side="right">
      <TooltipTrigger
        role="tab"
        aria-selected={selected}
        tabIndex={selected ? 0 : -1}
        data-tab-value={item.id}
        className={cn(
          "btn btn-ghost btn-sm relative size-8 min-h-0 p-0",
          selected && "bg-base-300 text-base-content",
          !selected && "text-(--stipe-fg-muted)",
        )}
        onClick={onSelect}
      >
        <Icon aria-hidden="true" className="size-4" />
        <span className="sr-only">{item.label}</span>
        {item.count === undefined ? null : (
          <span
            aria-hidden="true"
            className="absolute -top-px -right-px min-w-4 rounded-full bg-base-content px-2xs text-center font-mono text-[10px] leading-4 text-base-100"
          >
            {item.count}
          </span>
        )}
      </TooltipTrigger>
      <TooltipContent>{item.label}</TooltipContent>
    </Tooltip>
  );
}
