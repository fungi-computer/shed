import { Status } from "@fungi.computer/caps/components/status";
import { cn } from "@fungi.computer/caps/lib/cn";
import type { ComputerSummary } from "./computer-model.js";
import { computerStateTone, computerStateWord } from "./computer-state.js";

/**
 * The Team's Computers beside one Computer's page: a dot, the name and the
 * state word on one line each, on the rail's one background tone.
 */
export function ComputerRail({
  computers,
  selectedId,
  onSelect,
}: {
  computers: readonly ComputerSummary[];
  selectedId: string;
  onSelect: (computerId: string) => void;
}) {
  return (
    <ul className="m-0 grid min-w-0 grid-cols-[minmax(0,1fr)] list-none gap-2xs p-0">
      {computers.map((computer) => (
        <li key={computer.id} className="min-w-0">
          <button
            type="button"
            aria-current={computer.id === selectedId ? "page" : undefined}
            className={cn(
              "grid h-8 w-full min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-sm rounded-field border-l-2 border-transparent px-sm text-left hover:bg-base-100/60",
              computer.id === selectedId &&
                "border-secondary bg-base-100/60 font-semibold",
            )}
            onClick={() => {
              onSelect(computer.id);
            }}
          >
            <Status size="compact" tone={computerStateTone(computer.runtime)} />
            <span className="min-w-0 truncate">{computer.name}</span>
            <span className="text-xs font-normal whitespace-nowrap text-(--stipe-fg-muted)">
              {computer.runtime.state === "queued"
                ? "Queued"
                : computerStateWord(computer.runtime)}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
