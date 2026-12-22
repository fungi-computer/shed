import type { ComputerUsage } from "@fungi.computer/agar/computer";
import { Stat } from "@fungi.computer/caps/components/stat";
import { Button } from "@fungi.computer/caps/components/button";
import { EmptyState } from "@fungi.computer/caps/blocks/empty-state";
import { LoadingState } from "@fungi.computer/caps/blocks/loading-state";
import { formatDuration, formatRecordedCost } from "./computer-model.js";

/** Billing's recorded totals; no projected spend or invented awake history. */
export function UsageTab({
  usage,
  loading,
  failed,
  retry,
}: {
  usage: ComputerUsage | null;
  loading: boolean;
  failed: boolean;
  retry: (() => void) | undefined;
}) {
  if (loading)
    return (
      <LoadingState
        className="px-xl py-xs"
        size="sm"
        framed={false}
        message="Reading recorded usage"
      />
    );
  if (failed)
    return (
      <EmptyState
        variant="list"
        className="h-full"
        title="Usage isn't available"
        description="Try reading the recorded usage again."
        actions={
          retry ? (
            <Button size="sm" variant="outline" onClick={retry}>
              Try again
            </Button>
          ) : undefined
        }
      />
    );
  if (!usage)
    return (
      <EmptyState
        variant="list"
        className="h-full"
        title="Usage isn't available on this host"
        description="This host hasn't supplied a usage reading."
      />
    );
  if (usage.kind === "unmetered")
    return (
      <EmptyState
        variant="list"
        className="h-full"
        title="Not billed by Fungi"
        description="This Computer runs on your own hosting."
      />
    );
  const awake = (period: typeof usage.today) =>
    period.recordedThrough === null
      ? "—"
      : formatDuration(period.awakeMs / 1000);
  const cost = (period: typeof usage.today) =>
    formatRecordedCost(period) ?? "—";
  const stats = [
    { label: "Recorded awake today", value: awake(usage.today) },
    {
      label: "Cost today",
      value: cost(usage.today),
    },
    {
      label: "Recorded awake this month",
      value: awake(usage.month),
    },
    {
      label: "Cost this month",
      value: cost(usage.month),
    },
  ];
  const through = usage.month.recordedThrough;
  let note = "No recorded usage yet.";
  if (through !== null)
    note = `Recorded through ${new Date(through).toLocaleString(undefined, { timeZone: "UTC" })} UTC.`;
  else if (usage.month.amountCoefficient > 0)
    note = "Cost was recorded. Awake time wasn't recorded for this period.";
  return (
    <section
      aria-label="Recorded Computer usage"
      className="flex flex-col gap-lg px-xl py-sm"
    >
      <div className="grid grid-cols-4 gap-md max-sm:grid-cols-2">
        {stats.map((stat) => (
          <Stat
            key={stat.label}
            label={stat.label}
            value={stat.value}
            density="compact"
            appearance="plain"
          />
        ))}
      </div>
      <p className="m-0 max-w-[72ch] text-sm text-(--stipe-fg-muted)">
        Billed per second while awake. Sleeping is free. Periods use UTC. Costs
        reflect when charges were recorded. Usage is recorded at checkpoints, so
        these totals can lag behind the Computer's live uptime. {note}
      </p>
    </section>
  );
}
