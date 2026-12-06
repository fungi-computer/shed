import type { ComputerRuntimeState } from "@fungi.computer/agar/computer";
import { Keycap } from "@fungi.computer/caps/components/keycap";
import { ResizeHandle } from "@fungi.computer/caps/components/resize-handle";
import {
  Tabs,
  TabsList,
  TabsTrigger,
} from "@fungi.computer/caps/components/tabs";
import { cn } from "@fungi.computer/caps/lib/cn";
import { ChevronDown, ChevronLeft, ChevronUp } from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from "react";
import { ComputerFacts } from "./computer-facts.js";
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
    menu.onFiles ??
    menu.onUsage ??
    menu.onOpen ??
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
  facts: readonly (string | null | undefined | false)[];
  /** The one header button the state allows (Wake, Start again, Stop). */
  action?: ReactNode;
  menu: ComputerMenuActions;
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
 * One Computer: its name, state, facts and one action, then tabs over a
 * terminal drawer. Shed draws no bar of its own; the host window has those.
 * Areas part by space and type weight, and the only boxes are the preview
 * frame and the dark terminal well.
 */
export function ComputerPage({
  computerId,
  name,
  runtime,
  stateDetail,
  facts,
  action,
  menu,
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
      setWidth(element.getBoundingClientRect().width);
      setBodyHeight(content.getBoundingClientRect().height);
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
  const pageMenu = {
    ...menu,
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
        <header
          className={cn(
            "grid shrink-0 grid-cols-[minmax(0,1fr)_auto] items-start gap-x-md gap-y-2xs",
            narrow ? "px-lg pt-md" : "px-xl pt-lg",
          )}
        >
          <div className="flex min-w-0 items-center gap-md">
            {onBack ? (
              <button
                type="button"
                className="-ml-xs flex shrink-0 items-center gap-2xs text-(--stipe-fg-muted) hover:text-base-content"
                onClick={onBack}
              >
                <ChevronLeft aria-hidden="true" className="size-4" />
                Computers
              </button>
            ) : null}
            <h1 className="m-0 truncate text-xl font-semibold">{name}</h1>
            {runtime && !narrow ? (
              <ComputerState runtime={runtime} detail={stateDetail} />
            ) : null}
          </div>
          <div className="flex items-center gap-sm">
            {action}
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
          {narrow && runtime ? (
            <span className="col-span-2">
              <ComputerState runtime={runtime} detail={stateDetail} />
            </span>
          ) : null}
          <ComputerFacts
            facts={facts}
            className={cn("col-span-2", narrow && "whitespace-normal")}
          />
        </header>
        {solo ? null : (
          <Tabs
            value={selected}
            onValueChange={onTabChange}
            className={cn("shrink-0", narrow ? "px-lg pt-md" : "px-xl pt-md")}
          >
            <TabsList
              variant={narrow ? "segmented" : "bordered"}
              aria-label={`${name} views`}
            >
              {shownTabs.map((item) => (
                <TabsTrigger key={item.id} value={item.id}>
                  {item.label}
                  {item.count === undefined || narrow ? null : (
                    <span className="ml-xs font-mono text-xs font-normal text-(--stipe-fg-muted)">
                      {item.count}
                    </span>
                  )}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        )}
        <div ref={body} className="relative flex min-h-0 flex-1 flex-col pt-md">
          <div
            hidden={terminalTab}
            className={cn(
              "flex min-h-0 flex-col",
              drawer && drawerOpen ? "shrink-0" : "flex-1",
            )}
            style={drawer && drawerOpen ? { height: paneHeight } : undefined}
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
              {/* The terminal's one frame: its title bar and well inside. On
                  its own it is the page, so it draws no frame of its own. */}
              <div
                className={cn(
                  "flex min-h-0 flex-col overflow-hidden",
                  !solo && "rounded-box border border-base-300",
                  narrow ? "mx-lg mb-lg flex-1" : "mx-xl mb-md",
                  (!drawer || drawerOpen) && "flex-1",
                )}
              >
                {drawer ? (
                  <button
                    type="button"
                    aria-expanded={drawerOpen}
                    className={cn(
                      "flex h-8 shrink-0 items-center gap-sm px-md text-left font-mono text-xs text-(--stipe-fg-muted) shed-terminal-bar",
                      drawerOpen && "border-b border-base-300",
                    )}
                    onClick={() => {
                      setDrawerOpen((open) => !open);
                    }}
                  >
                    <span className="min-w-0 flex-1 truncate">
                      {terminalLabel}
                    </span>
                    {drawerOpen ? (
                      <ChevronDown aria-hidden="true" className="size-4" />
                    ) : (
                      <ChevronUp aria-hidden="true" className="size-4" />
                    )}
                    <Keycap size="hint" className="shrink-0 whitespace-nowrap">
                      Ctrl `
                    </Keycap>
                  </button>
                ) : null}
                <div
                  className={cn(
                    "flex min-h-0 flex-1",
                    solo ? "bg-base-100" : "bg-base-200 shed-terminal-well",
                  )}
                  hidden={drawer && !drawerOpen}
                >
                  {terminal}
                </div>
              </div>
            </section>
          ) : null}
        </div>
      </main>
    </div>
  );
}
