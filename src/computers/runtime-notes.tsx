import type {
  ComputerProcess,
  ComputerRuntimeState,
} from "@fungi.computer/agar/computer";
import { Button } from "@fungi.computer/caps/components/button";
import { Loader } from "@fungi.computer/caps/components/loader";
import { computerStateWord } from "./computer-state.js";
import type { ReactNode } from "react";
import { asSentence } from "../sentence.js";

/** The one start a card offers: Wake, or Start again after a failed start. */
export type RuntimeCardAction = Readonly<{
  label: string;
  run: () => void;
  pending: boolean;
}>;

/**
 * The calm card over a dimmed page while the Computer is not running: what
 * state it is in, what it stopped, and the one way back. Only states the host
 * reports appear: no step list, no estimate.
 */
export function RuntimeCard({
  name,
  runtime,
  processes,
  action,
}: {
  name: string;
  runtime: ComputerRuntimeState;
  processes: readonly ComputerProcess[] | null;
  action: RuntimeCardAction | null;
}) {
  const button = action ? (
    <Button
      size="sm"
      variant="outline"
      loading={action.pending}
      onClick={action.run}
    >
      {action.label}
    </Button>
  ) : null;
  switch (runtime.state) {
    case "running":
      return null;
    case "sleeping": {
      const stopped =
        processes?.filter((process) => process.endedReason === "idle-sleep") ??
        [];
      return (
        <Card title="Computer is sleeping" action={button}>
          {stopped.length > 0 ? (
            <>
              Wake to resume{" "}
              {stopped.map((process, index) => (
                <span key={process.id}>
                  {index === 0 ? null : " and "}
                  <span className="font-mono">{process.command}</span>
                </span>
              ))}
              .
            </>
          ) : (
            (runtime.reason ??
            "It costs nothing while asleep. Files are saved.")
          )}
        </Card>
      );
    }
    case "starting":
      return (
        <Card title={`Starting ${name}`} action={null}>
          <span className="flex items-center gap-sm">
            <Loader size="sm" tone="current" label={`Starting ${name}`} />
            It wakes with its files where you left them.
          </span>
        </Card>
      );
    case "queued":
      return (
        <Card title={computerStateWord(runtime)} action={null}>
          It starts when capacity is available.
        </Card>
      );
    case "start_failed":
      return (
        <Card title={`${name} didn't start`} action={button}>
          {runtime.reason === undefined
            ? "Start it again. Its files are where you left them."
            : asSentence(runtime.reason)}
        </Card>
      );
  }
}

function Card({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action: ReactNode;
}) {
  return (
    <div
      className="flex w-full max-w-[400px] flex-col items-start gap-sm rounded-box border border-base-300 bg-base-200 p-lg"
      role="status"
      data-runtime-card
    >
      <h2 className="m-0 text-sm font-semibold">{title}</h2>
      <p className="m-0 text-sm text-(--stipe-fg-muted)">{children}</p>
      {action}
    </div>
  );
}
