import { EmptyState } from "@fungi.computer/caps/blocks/empty-state";
import { Button } from "@fungi.computer/caps/components/button";
import { SearchInput } from "@fungi.computer/caps/components/input";
import { Select } from "@fungi.computer/caps/components/select";
import { cn } from "@fungi.computer/caps/lib/cn";
import { BookOpen, Plus, Search } from "lucide-react";
import { useState } from "react";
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
 * table; a phone-width window shows compact rows under a segmented control.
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
  const actionsFor = (computer: ComputerSummary): ComputerMenuActions => {
    const actions = {
      onOpen: () => {
        onOpen(computer.id);
      },
      ...menuActions?.(computer),
    };
    if (computer.runtime.state === "start_failed" && onStartAgain)
      return {
        ...actions,
        onStartAgain: () => {
          onStartAgain(computer.id);
        },
      };
    return actions;
  };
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
          <Button size="sm" onClick={onCreate}>
            <Plus aria-hidden="true" className="size-4" />
            <span className="@2xl:hidden">New</span>
            <span className="hidden @2xl:inline">New Computer</span>
          </Button>
        </header>
        <div className="mt-sm @2xl:hidden">
          <SearchInput
            aria-label="Search name or id"
            placeholder="Search name or id"
            className="input-sm"
            value={query}
            onChange={(event) => {
              setQuery(event.currentTarget.value);
            }}
          />
        </div>
        {computers.length > 0 ? (
          <Select
            aria-label="Filter Computers"
            value={filter}
            onChange={(event) => {
              setFilter(
                filters.find(({ id }) => id === event.currentTarget.value)
                  ?.id ?? "all",
              );
            }}
            className="select-sm mt-sm w-full pl-lg pr-3xl @2xl:hidden"
          >
            {filters.map(({ id, label }) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </Select>
        ) : null}
        {empty ?? (
          <div className="mt-lg overflow-hidden rounded-box border border-base-300 bg-base-100 @2xl:mt-xl">
            <ComputersTable
              computers={shown}
              onOpen={onOpen}
              menuActions={actionsFor}
            />
            <ComputersRows
              computers={shown}
              onOpen={onOpen}
              menuActions={actionsFor}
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
}: {
  computers: readonly ComputerSummary[];
  onOpen: (computerId: string) => void;
  menuActions: ComputersListProps["menuActions"];
}) {
  const head =
    "h-8 px-md text-left text-[11px] font-semibold uppercase tracking-wide text-(--stipe-fg-muted)";
  return (
    <table className="hidden w-full border-collapse @2xl:table [&_td]:border-0 [&_td:not(:last-child)]:px-md [&_td:last-child]:px-0 [&_td]:py-0 [&_th]:border-0 [&_th]:py-0 [&_tbody_tr]:border-t [&_tbody_tr]:border-base-300">
      <thead className="bg-base-200/60">
        <tr>
          <th className={head}>Name</th>
          <th className={head}>Size</th>
          <th className={head}>State</th>
          <th className={cn(head, "text-right")}>Processes</th>
          <th className={cn(head, "text-right")}>Today</th>
          <th className={cn(head, "w-7 px-0")}>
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
            <td className="text-xs">{computer.size.label}</td>
            <td>
              <span className="flex items-center gap-md">
                <ComputerState
                  runtime={computer.runtime}
                  detail={stateDetail(computer)}
                />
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
                className="size-6"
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
  menuActions,
}: {
  computers: readonly ComputerSummary[];
  onOpen: (computerId: string) => void;
  menuActions: ComputersListProps["menuActions"];
}) {
  return (
    <ul className="m-0 grid list-none divide-y divide-base-300 p-0 @2xl:hidden">
      {computers.map((computer) => (
        <li
          key={computer.id}
          data-computer-row={computer.id}
          className="flex h-8 items-center gap-sm px-sm"
        >
          <button
            type="button"
            className="flex min-w-0 flex-1 items-center gap-sm text-left text-xs"
            onClick={() => {
              onOpen(computer.id);
            }}
          >
            <span className="min-w-0 truncate font-semibold">
              {computer.name}
            </span>
            <span aria-hidden="true">·</span>
            <ComputerState runtime={computer.runtime} className="shrink-0" />
          </button>
          <ComputerMenu
            computerId={computer.id}
            name={computer.name}
            className="size-6 shrink-0"
            actions={menuActions?.(computer) ?? {}}
          />
        </li>
      ))}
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
    <EmptyState
      data-absence="computers-empty"
      variant="list"
      title="No Computers yet"
      description={`A Linux machine for your Team. ${
        fromHourlyUsd === undefined
          ? "Free while asleep."
          : `From ${formatHourly(fromHourlyUsd)}; free while asleep.`
      }`}
      actionList={[
        { label: "New Computer", icon: <Plus />, onSelect: onCreate },
        ...(guideHref
          ? [
              {
                label: "How Computers work",
                icon: <BookOpen />,
                meta: "docs",
                onSelect: () => {
                  globalThis.open(guideHref, "_blank", "noopener");
                },
              },
            ]
          : []),
      ]}
    />
  );
}
