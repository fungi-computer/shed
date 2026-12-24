import {
  computerPortExposureSchema,
  type ComputerProcess,
} from "@fungi.computer/agar/computer";
import { EmptyState } from "@fungi.computer/caps/blocks/empty-state";
import { LoadingState } from "@fungi.computer/caps/blocks/loading-state";
import { Button } from "@fungi.computer/caps/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@fungi.computer/caps/components/dropdown-menu";
import { IconButton } from "@fungi.computer/caps/components/icon-button";
import { Input } from "@fungi.computer/caps/components/input";
import { InputGroup } from "@fungi.computer/caps/components/input-group";
import { Status } from "@fungi.computer/caps/components/status";
import { Option, Schema } from "effect";
import { ExternalLink, Eye, MoreHorizontal, RefreshCw } from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { toast } from "@fungi.computer/caps/components/toaster";
import { reportCatchFailure } from "../failure.js";
import type { ShedData } from "../shed-data.js";
import { PreviewNotConfigured, type PreviewPort } from "./preview-pane.js";

const readPort = Schema.decodeUnknownOption(
  computerPortExposureSchema.fields.port,
);

const head =
  "h-8 px-sm text-left text-[11px] font-semibold uppercase tracking-wide text-(--stipe-fg-muted)";

/**
 * The Computer's exposed ports: what serves each one, and a way to open it,
 * preview it here, or stop exposing it. A failed change is a toast; the row
 * keeps its place.
 */
export function PortsTab({
  ports: {
    items: ports,
    status,
    setup,
    failure,
    actions,
    refresh,
    expose,
    unexpose,
  },
  processes,
  onPreview,
}: {
  ports: ShedData["ports"];
  processes: readonly ComputerProcess[] | null;
  onPreview: (port: PreviewPort) => void;
}) {
  const inputId = useId();
  const [draft, setDraft] = useState("");
  const [exposing, setExposing] = useState(false);
  // A change that settles after the page moved to another Computer says nothing.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const exposeDraft = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const port = Option.getOrNull(readPort(Number(draft)));
    if (port === null || draft.trim() === "") {
      toast.error("Use a port from 1 to 65535.", { closeButton: true });
      return;
    }
    if (!expose) return;
    setExposing(true);
    void Promise.resolve(expose(port)).then((exposed) => {
      if (!mounted.current) return;
      setExposing(false);
      if (exposed === true) setDraft("");
      else
        reportCatchFailure(
          `Couldn't expose port ${String(port)}`,
          exposed.failed,
        );
    });
  };
  const stopExposing = (port: number) => {
    if (!unexpose) return;
    void Promise.resolve(unexpose(port)).then((removed) => {
      if (removed !== true && mounted.current)
        reportCatchFailure(
          `Couldn't stop exposing port ${String(port)}`,
          removed.failed,
        );
    });
  };
  if (status === "not-configured")
    return <PreviewNotConfigured setup={setup} />;
  const pending = [...(actions ?? [])].filter(
    ([port, action]) =>
      action.expose &&
      action.status === "pending" &&
      !ports?.some((item) => item.port === port),
  );
  const servedBy = (port: number) =>
    processes?.find(
      (process) => process.state === "running" && process.port === port,
    )?.command ?? null;
  return (
    <div className="flex h-full min-h-0 flex-col px-xl pb-xl">
      <div className="flex shrink-0 items-center gap-sm py-sm">
        <form
          className="flex min-w-0 items-center gap-sm"
          aria-label="Expose a port"
          onSubmit={exposeDraft}
        >
          <label
            htmlFor={inputId}
            className="font-mono text-sm text-(--stipe-fg-muted)"
          >
            Port
          </label>
          <InputGroup className="w-auto min-w-0 font-mono">
            <Input
              id={inputId}
              inputMode="numeric"
              placeholder="5173"
              className="input-sm w-20 max-w-20 font-mono pointer-coarse:w-24 pointer-coarse:max-w-24"
              value={draft}
              disabled={!expose}
              onChange={(event) => {
                setDraft(event.currentTarget.value);
              }}
            />
            <Button
              type="submit"
              size="sm"
              variant="outline"
              disabled={!expose}
              loading={exposing}
            >
              Expose port
            </Button>
          </InputGroup>
        </form>
        {refresh ? (
          <IconButton
            aria-label="Refresh exposed ports"
            title="Refresh exposed ports"
            icon={<RefreshCw />}
            iconSize="sm"
            onClick={() => void refresh()}
          />
        ) : null}
      </div>
      {status === "error" && ports !== null && ports.length > 0 ? (
        <p role="status" className="m-0 pb-sm text-sm text-(--stipe-fg-muted)">
          The list may be out of date.
        </p>
      ) : null}
      {ports === null && status === "loading" ? (
        <LoadingState
          message="Loading exposed ports"
          size="sm"
          framed={false}
        />
      ) : (ports === null || ports.length === 0) && pending.length === 0 ? (
        <EmptyState
          variant="list"
          className="min-h-0 flex-1"
          title={
            status === "error" || status === "unavailable"
              ? "Ports can't be listed right now"
              : "No ports exposed"
          }
          description={
            status === "error" || status === "unavailable"
              ? (failure?.message ?? "The host hasn't supplied a port reading.")
              : "Expose a web server's port to preview it and open it in a tab."
          }
          actions={
            status === "error" && refresh ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => void refresh()}
              >
                Try again
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="w-fit max-w-full overflow-auto rounded-box border border-base-300 bg-base-100">
          <table className="w-full border-collapse text-xs [&_td]:border-0 [&_td]:py-0 [&_th]:border-0 [&_th]:py-0 [&_tbody_tr]:border-t [&_tbody_tr]:border-base-300">
            <thead className="bg-base-200/60">
              <tr>
                <th className={head}>Port</th>
                <th className={head}>From</th>
                <th className={head}>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {pending.map(([port]) => (
                <tr key={port} className="h-8" data-shed-port={port}>
                  <td className="px-sm font-mono">{port}</td>
                  <td className="px-sm">
                    <Status
                      size="compact"
                      tone="warning"
                      motion="pulse"
                      label="Exposing"
                    />
                  </td>
                  <td />
                </tr>
              ))}
              {(ports ?? []).map((port) => {
                const removing =
                  actions?.get(port.port)?.status === "pending" &&
                  actions.get(port.port)?.expose === false;
                const command = servedBy(port.port);
                return (
                  <tr
                    key={port.port}
                    className="group h-8 hover:bg-base-200/70"
                    data-shed-port={port.port}
                  >
                    <td className="rounded-l-field px-sm font-mono">
                      {port.port}
                    </td>
                    <td className="px-sm font-mono text-xs">
                      {removing ? (
                        <Status
                          size="compact"
                          tone="neutral"
                          motion="pulse"
                          label="Removing"
                        />
                      ) : (
                        (command ?? (
                          <span className="text-(--stipe-fg-muted)">—</span>
                        ))
                      )}
                    </td>
                    <td className="rounded-r-field px-xs">
                      <span className="flex items-center justify-end gap-2xs">
                        {port.openMode === "inline" ? (
                          <IconButton
                            aria-label={`Preview port ${String(port.port)}`}
                            title="Preview here"
                            icon={<Eye />}
                            iconSize="sm"
                            onClick={() => {
                              onPreview(port);
                            }}
                          />
                        ) : null}
                        <IconButton
                          aria-label={`Open port ${String(port.port)} in a new tab`}
                          title="Open in a new tab"
                          icon={<ExternalLink />}
                          iconSize="sm"
                          onClick={() => {
                            window.open(
                              port.previewUrl,
                              "_blank",
                              "noopener,noreferrer",
                            );
                          }}
                        />
                        <DropdownMenu>
                          <DropdownMenuTrigger
                            aria-label={`More for port ${String(port.port)}`}
                            className="btn-ghost btn-xs btn-circle caps-icon-button"
                            disabled={!unexpose || removing}
                          >
                            <MoreHorizontal
                              aria-hidden="true"
                              className="size-4"
                            />
                          </DropdownMenuTrigger>
                          <DropdownMenuContent>
                            <DropdownMenuItem
                              variant="destructive"
                              onSelect={() => {
                                stopExposing(port.port);
                              }}
                            >
                              Stop exposing
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
