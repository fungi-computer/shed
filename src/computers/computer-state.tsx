import type { ComputerRuntimeState } from "@fungi.computer/agar/computer";
import {
  Status,
  type StatusTone,
} from "@fungi.computer/caps/components/status";
import { cn } from "@fungi.computer/caps/lib/cn";

const tones = {
  running: "success",
  sleeping: "neutral",
  starting: "warning",
  queued: "warning",
  start_failed: "error",
} satisfies Record<ComputerRuntimeState["state"], StatusTone>;

/** The status dot's tone for a runtime state. */
export function computerStateTone(runtime: ComputerRuntimeState): StatusTone {
  return tones[runtime.state];
}

/** The one word for a runtime state: "Queued · 1 ahead" counts the starts in front. */
export function computerStateWord(runtime: ComputerRuntimeState): string {
  switch (runtime.state) {
    case "running":
      return "Running";
    case "sleeping":
      return "Sleeping";
    case "starting":
      return "Starting";
    case "queued":
      return runtime.position <= 1
        ? "Queued · next"
        : `Queued · ${String(runtime.position - 1)} ahead`;
    case "start_failed":
      return "Start failed";
  }
}

/**
 * A Computer's state as a dot and its word, never a bare dot. `detail`
 * follows the word ("Running · 2h 14m"); a starting or queued Computer
 * pulses quietly while it waits.
 */
export function ComputerState({
  runtime,
  detail,
  dotOnly = false,
  className,
}: {
  runtime: ComputerRuntimeState;
  detail?: string | null | undefined;
  /** Only the dot is drawn; the word stays for screen readers and the tooltip. */
  dotOnly?: boolean;
  className?: string;
}) {
  const word = computerStateWord(runtime);
  return (
    <Status
      size="compact"
      className={cn("shed-computer-state", className)}
      data-computer-state={runtime.state}
      tone={computerStateTone(runtime)}
      motion={
        runtime.state === "starting" || runtime.state === "queued"
          ? "pulse"
          : "none"
      }
      title={detail ? `${word} · ${detail}` : word}
      label={
        dotOnly ? (
          <span className="sr-only">
            {detail ? `${word} · ${detail}` : word}
          </span>
        ) : detail ? (
          `${word} · ${detail}`
        ) : (
          word
        )
      }
    />
  );
}
