import type {
  ComputerProcess,
  ComputerRuntimeState,
} from "@fungi.computer/agar/computer";
import { Loader } from "@fungi.computer/caps/components/loader";
import { PreviewNote } from "./preview-pane.js";

/**
 * What the page says in place of the preview while the Computer is not
 * running. Only states the host reports appear: no step list, no estimate.
 */
export function RuntimeNote({
  name,
  runtime,
  processes,
}: {
  name: string;
  runtime: ComputerRuntimeState;
  processes: readonly ComputerProcess[] | null;
}) {
  switch (runtime.state) {
    case "running":
      return null;
    case "sleeping": {
      const stopped =
        processes
          ?.filter((process) => process.endedReason === "idle-sleep")
          .map((process) => process.command) ?? [];
      return (
        <PreviewNote title={`${name} is asleep`}>
          {runtime.reason ?? "It costs nothing while asleep. Files are saved."}
          {stopped.length > 0 ? (
            <>
              {" "}
              Processes that were running stopped:{" "}
              <span className="font-mono">{stopped.join(", ")}</span>.
            </>
          ) : null}
        </PreviewNote>
      );
    }
    case "starting":
      return (
        <div className="grid justify-items-center gap-sm" role="status">
          <Loader size="sm" tone="current" label={`Starting ${name}`} />
          <p className="m-0 text-sm text-(--stipe-fg-muted)">Starting {name}</p>
        </div>
      );
    case "queued":
      return (
        <PreviewNote title={`${name} is queued`}>
          It starts when capacity is available.
        </PreviewNote>
      );
    case "start_failed":
      return (
        <PreviewNote title={`${name} didn't start`}>
          {runtime.reason ??
            "Start it again. Its files are where you left them."}
        </PreviewNote>
      );
  }
}
