import { Button } from "@fungi.computer/caps/components/button";
import { SearchInput } from "@fungi.computer/caps/components/input";
import {
  Tabs,
  TabsList,
  TabsTrigger,
} from "@fungi.computer/caps/components/tabs";
import { cn } from "@fungi.computer/caps/lib/cn";
import { Sigil } from "@fungi.computer/sigils";
import { Plus, Search } from "lucide-react";
import { useState, type ReactNode } from "react";
import { ComputerMenu, type ComputerMenuActions } from "./computer-menu.js";
import {
  formatHourly,
  formatUsd,
  holdsRunningSlot,
  stateDetail,
  type ComputerSummary,
} from "./computer-model.js";
import { ComputerState } from "./computer-state.js";

type ComputersFilter = "all" | "running" | "sleeping" | "attention";

const filters = [
  { id: "all", label: "All" },
  { id: "running", label: "Running" },
  { id: "sleeping", label: "Sleeping" },
  { id: "attention", label: "Needs attention" },
] as const satisfies readonly { id: ComputersFilter; label: string }[];

/** The phone segmented control keeps the three filters a thumb needs. */
const phoneFilters = filters.slice(0, 3);

function matchesFilter(computer: ComputerSummary, filter: ComputersFilter) {
  switch (filter) {
    case "all":
      return true;
    case "running":
      return holdsRunningSlot(computer.runtime);
    case "sleeping":
      return computer.runtime.state === "sleeping";
    case "attention":
      return computer.runtime.state === "start_failed";
  }
}

function matchesQuery(computer: ComputerSummary, query: string) {
  const needle = query.trim().toLowerCase();
  return (
    needle === "" ||
    computer.name.toLowerCase().includes(needle) ||
    computer.id.toLowerCase().includes(needle)
  );
}

export type ComputersListProps = {
  computers: readonly ComputerSummary[];
  /** How many Computers the Team may run at once. */
  runningLimit: number;
  onOpen: (computerId: string) => void;
  onCreate: () => void;
  /** Start a Computer whose start failed; absent where the host cannot. */
  onStartAgain?: ((computerId: string) => void) | undefined;
  /** The row menu's actions for one Computer, as far as its host allows. */
  menuActions?:
    ((computer: ComputerSummary) => ComputerMenuActions) | undefined;
  /** Where "How Computers work" leads. */
  guideHref?: string | undefined;
  /** The smallest size's hourly price, for the first-run invitation. */
  fromHourlyUsd?: number | undefined;
};

/**
 * The Team's Computers. A wide window shows a filter rail beside one quiet
 * table; a phone-width window shows two-line rows under a segmented control.
 * The fleet total is said once, under the title.
 */
export function ComputersList({
  computers,
  runningLimit,
  onOpen,
  onCreate,
  onStartAgain,
  menuActions,
  guideHref,
  fromHourlyUsd,
}: ComputersListProps) {
  const [filter, setFilter] = useState<ComputersFilter>("all");
  const [query, setQuery] = useState("");
  const running = computers.filter((computer) =>
    holdsRunningSlot(computer.runtime),
  ).length;
  const costToday = computers.reduce(
    (total, computer) => total + computer.costTodayUsd,
    0,
  );
  const shown = computers.filter(
    (computer) =>
      matchesFilter(computer, filter) && matchesQuery(computer, query),
  );
  const summary = `${String(running)} of ${String(runningLimit)} running · ${formatUsd(costToday)} today`;
  const startAgain = (computer: ComputerSummary) =>
    computer.runtime.state === "start_failed" && onStartAgain ? (
      <button
        type="button"
        className="shed-start-again text-xs font-semibold text-error underline-offset-2 hover:underline"
        onClick={(event) => {
          event.stopPropagation();
          onStartAgain(computer.id);
        }}
      >
        Start again
      </button>
    ) : null;
  const empty =
    computers.length === 0 ? (
      <ComputersEmpty
        onCreate={onCreate}
        guideHref={guideHref}
        fromHourlyUsd={fromHourlyUsd}
      />
    ) : shown.length === 0 ? (
      <p className="m-0 px-sm py-xl text-sm text-(--stipe-fg-muted)">
        No Computers match.
      </p>
    ) : null;
  return (
    <main
      className="@container flex h-full min-h-0 w-full bg-base-100 font-sans text-sm text-base-content"
      aria-label="Computers"
    >
      <nav
        aria-label="Filter Computers"
        className="hidden w-[200px] shrink-0 flex-col gap-2xs bg-base-200 px-sm py-xl @2xl:flex"
      >
        {filters.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            aria-pressed={filter === id}
            data-computers-filter={id}
            className={cn(
              "flex h-8 items-center justify-between rounded-field border-l-2 border-transparent px-md text-left transition-colors hover:bg-base-100/60",
              filter === id && "border-secondary bg-base-100/60 font-semibold",
            )}
            onClick={() => {
              setFilter(id);
            }}
          >
            <span>{label}</span>
            <span className="font-mono text-xs font-normal text-(--stipe-fg-muted)">
              {
                computers.filter((computer) => matchesFilter(computer, id))
                  .length
              }
            </span>
          </button>
        ))}
      </nav>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-auto px-lg py-lg @2xl:px-xl @2xl:py-xl">
        <header className="flex items-start gap-md">
          <div className="min-w-0 flex-1">
            <h1 className="m-0 text-lg font-semibold">Computers</h1>
            <p className="m-0 mt-2xs font-mono text-xs text-(--stipe-fg-muted)">
              {summary}
            </p>
          </div>
          {computers.length > 0 ? (
            <div className="hidden w-56 shrink-0 @2xl:block">
              <SearchInput
                aria-label="Search name or id"
                placeholder="Search name or id"
                leading={<Search className="size-4" />}
                value={query}
                className="input-sm w-full"
                onChange={(event) => {
                  setQuery(event.currentTarget.value);
                }}
              />
            </div>
          ) : null}
          {/* The first-run invitation carries the only New Computer then. */}
          {computers.length > 0 ? (
            <Button size="sm" onClick={onCreate}>
              <Plus aria-hidden="true" className="size-4" />
              <span className="@2xl:hidden">New</span>
              <span className="hidden @2xl:inline">New Computer</span>
            </Button>
          ) : null}
        </header>
        {computers.length > 0 ? (
          <Tabs
            value={filter}
            onValueChange={(value) => {
              setFilter(
                phoneFilters.find(({ id }) => id === value)?.id ?? "all",
              );
            }}
            className="mt-lg @2xl:hidden"
          >
            <TabsList variant="segmented" aria-label="Filter Computers">
              {phoneFilters.map(({ id, label }) => (
                <TabsTrigger key={id} value={id}>
                  {label}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        ) : null}
        {empty ?? (
          <div className="mt-lg overflow-hidden rounded-box border border-base-300 bg-base-100 @2xl:mt-xl">
            <ComputersTable
              computers={shown}
              onOpen={onOpen}
              menuActions={menuActions}
              startAgain={startAgain}
            />
            <ComputersRows
              computers={shown}
              onOpen={onOpen}
              startAgain={startAgain}
            />
          </div>
        )}
      </div>
    </main>
  );
}

function ComputersTable({
  computers,
  onOpen,
  menuActions,
  startAgain,
}: {
  computers: readonly ComputerSummary[];
  onOpen: (computerId: string) => void;
  menuActions: ComputersListProps["menuActions"];
  startAgain: (computer: ComputerSummary) => ReactNode;
}) {
  const head =
    "h-8 px-md text-left text-[11px] font-semibold uppercase tracking-wide text-(--stipe-fg-muted)";
  return (
    <table className="hidden w-full border-collapse @2xl:table [&_td]:border-0 [&_td]:px-md [&_td]:py-0 [&_th]:border-0 [&_th]:py-0 [&_tbody_tr]:border-t [&_tbody_tr]:border-base-300">
      <thead className="bg-base-200/60">
        <tr>
          <th className={head}>Name</th>
          <th className={head}>Size</th>
          <th className={head}>State</th>
          <th className={cn(head, "text-right")}>Processes</th>
          <th className={cn(head, "text-right")}>Today</th>
          <th className={cn(head, "w-10")}>
            <span className="sr-only">Actions</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {computers.map((computer) => (
          <tr
            key={computer.id}
            data-computer-row={computer.id}
            className="group h-8 cursor-pointer hover:bg-base-200/70"
            onClick={() => {
              onOpen(computer.id);
            }}
          >
            <td>
              <button
                type="button"
                className="flex min-w-0 items-baseline gap-sm text-left"
                onClick={(event) => {
                  event.stopPropagation();
                  onOpen(computer.id);
                }}
              >
                <span className="truncate font-semibold">{computer.name}</span>
                <span className="truncate font-mono text-xs text-(--stipe-fg-muted)">
                  {computer.id}
                </span>
              </button>
            </td>
            <td>{computer.size.label}</td>
            <td>
              <span className="flex items-center gap-md">
                <ComputerState
                  runtime={computer.runtime}
                  detail={stateDetail(computer)}
                />
                {startAgain(computer)}
              </span>
            </td>
            <td className="text-right font-mono text-xs">
              {computer.runningProcesses}
            </td>
            <td className="text-right font-mono text-xs">
              {formatUsd(computer.costTodayUsd)}
            </td>
            <td
              className="text-right"
              onClick={(event) => {
                event.stopPropagation();
              }}
            >
              <ComputerMenu
                computerId={computer.id}
                name={computer.name}
                className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 group-focus-within:opacity-100 data-popup-open:opacity-100"
                actions={{
                  onOpen: () => {
                    onOpen(computer.id);
                  },
                  ...menuActions?.(computer),
                }}
              />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function ComputersRows({
  computers,
  onOpen,
  startAgain,
}: {
  computers: readonly ComputerSummary[];
  onOpen: (computerId: string) => void;
  startAgain: (computer: ComputerSummary) => ReactNode;
}) {
  return (
    <ul className="m-0 grid list-none divide-y divide-base-300 p-0 @2xl:hidden">
      {computers.map((computer) => {
        const detail = stateDetail(computer);
        return (
          <li key={computer.id} data-computer-row={computer.id} className="h-8">
            <div
              role="button"
              tabIndex={0}
              className="grid h-full gap-0 px-md hover:bg-base-200/70"
              onClick={() => {
                onOpen(computer.id);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onOpen(computer.id);
                }
              }}
            >
              <span className="flex min-w-0 items-center gap-x-md leading-4">
                <span className="min-w-0 truncate font-semibold">
                  {computer.name}
                </span>
                <ComputerState runtime={computer.runtime} />
                {startAgain(computer)}
              </span>
              <span className="truncate font-mono text-[11px] leading-3 text-(--stipe-fg-muted)">
                {[
                  computer.size.label,
                  detail,
                  `${formatUsd(computer.costTodayUsd)} today`,
                ]
                  .filter((part) => part)
                  .join(" · ")}
              </span>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function ComputersEmpty({
  onCreate,
  guideHref,
  fromHourlyUsd,
}: {
  onCreate: () => void;
  guideHref: string | undefined;
  fromHourlyUsd: number | undefined;
}) {
  return (
    <section
      className="m-auto grid max-w-md justify-items-center gap-md py-3xl text-center"
      data-absence="computers-empty"
    >
      <Sigil name="computer" size={32} />
      <h2 className="m-0 text-base font-semibold">No Computers yet</h2>
      <p className="m-0 text-sm text-(--stipe-fg-muted)">
        A Computer is a Linux machine for your Team. Run a dev server, share a
        preview, or give an Agent somewhere to work.{" "}
        {fromHourlyUsd === undefined
          ? "Free while asleep."
          : `From ${formatHourly(fromHourlyUsd)}; free while asleep.`}
      </p>
      <div className="flex items-center gap-md">
        <Button size="sm" onClick={onCreate}>
          <Plus aria-hidden="true" className="size-4" />
          New Computer
        </Button>
        {guideHref ? (
          <a
            className="link text-sm"
            href={guideHref}
            target="_blank"
            rel="noreferrer"
          >
            How Computers work
          </a>
        ) : null}
      </div>
    </section>
  );
}
