import type { ComputerRuntimeState } from "@fungi.computer/agar/computer";

/** One Computer size as its host prices it. The host owns the price. */
export type ComputerSizeOffer = Readonly<{
  id: "small" | "default" | "large";
  label: string;
  vcpus: number;
  memoryGib: number;
  /** US dollars per hour awake, billed per second. */
  hourlyUsd: number;
}>;

/**
 * One of the Team's Computers, as a fleet host reports it. Shed only draws
 * this shape; the host that lists Computers for Apps supplies every value.
 */
export type ComputerSummary = Readonly<{
  id: string;
  name: string;
  size: ComputerSizeOffer;
  runtime: ComputerRuntimeState;
  /** Seconds in the current state: time awake, time starting, or time asleep. */
  stateSeconds: number | null;
  keepAwake: boolean;
  /** Processes running now, not every process the Computer remembers. */
  runningProcesses: number;
  costTodayUsd: number;
}>;

/** "12s", "38m", "2h 14m", "5h 02m". */
export function formatDuration(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  if (whole < 60) return `${String(whole)}s`;
  const minutes = Math.floor(whole / 60);
  if (minutes < 60) return `${String(minutes)}m`;
  const hours = Math.floor(minutes / 60);
  return `${String(hours)}h ${String(minutes % 60).padStart(2, "0")}m`;
}

/** Billing states rates and charges in 1/100,000 of a US dollar. */
export function coefficientToUsd(coefficient: number): number {
  return coefficient / 100_000;
}

/** "$0.07". */
export function formatUsd(usd: number): string {
  return `$${usd.toFixed(2)}`;
}

/** Missing coverage is absent; a positive checkpoint charge remains known. */
export function formatRecordedCost(period: {
  amountCoefficient: number;
  recordedThrough: number | null;
}): string | null {
  if (period.recordedThrough === null && period.amountCoefficient === 0)
    return null;
  const usd = coefficientToUsd(period.amountCoefficient);
  return usd > 0 && usd < 0.01 ? "<$0.01" : formatUsd(usd);
}

/**
 * An hourly quote in cents: "$0.16/h". Under ten cents a half-cent price keeps
 * its third digit ("$0.015/h"), so Small never reads as two cents.
 */
export function formatHourly(usd: number): string {
  const digits = usd >= 0.1 ? 2 : 3;
  return `${new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: digits }).format(usd)}/h`;
}

/** "4 vCPU · 8 GiB". */
export function sizeResources(
  size: Pick<ComputerSizeOffer, "vcpus" | "memoryGib">,
): string {
  return `${String(size.vcpus)} vCPU · ${String(size.memoryGib)} GiB`;
}

/** The detail after a list row's state word: "2h 14m · kept awake", "38m ago". */
export function stateDetail(computer: ComputerSummary): string | null {
  const seconds = computer.stateSeconds;
  switch (computer.runtime.state) {
    case "running":
      return [
        seconds === null ? null : formatDuration(seconds),
        computer.keepAwake ? "kept awake" : null,
      ]
        .filter((part) => part !== null)
        .join(" · ");
    case "sleeping":
      return seconds === null ? null : `${formatDuration(seconds)} ago`;
    case "starting":
      return seconds === null ? null : formatDuration(seconds);
    case "queued":
    case "start_failed":
      return null;
  }
}

/**
 * A Computer page's facts line: size, resources, price and cost today. How
 * long it has been up belongs to the state beside the name, said once.
 */
export function summaryFacts(computer: ComputerSummary): readonly string[] {
  return [
    computer.size.label,
    sizeResources(computer.size),
    formatHourly(computer.size.hourlyUsd),
    `${formatUsd(computer.costTodayUsd)} today`,
  ];
}

/**
 * A starting Computer already holds one of the Team's running slots, so it
 * counts as running toward the limit and in the Running filter.
 */
export function holdsRunningSlot(runtime: ComputerRuntimeState): boolean {
  return runtime.state === "running" || runtime.state === "starting";
}

/** What a whole day awake costs at this size; sleeping is free. */
export function dailyCostLine(size: ComputerSizeOffer): string {
  return `About ${formatUsd(size.hourlyUsd * 24)} a day awake · free while asleep`;
}
