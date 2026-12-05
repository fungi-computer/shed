import {
  computerPortExposureSchema,
  type ComputerProcess,
} from "@fungi.computer/agar/computer";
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
import { Status } from "@fungi.computer/caps/components/status";
import { cn } from "@fungi.computer/caps/lib/cn";
import { Option, Schema } from "effect";
import { ExternalLink, Eye, MoreHorizontal, RefreshCw } from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { toast } from "@fungi.computer/caps/components/toaster";
import { reportCatchFailure } from "../failure.js";
import type { ShedData } from "../shed-data.js";
import { PreviewNote, type PreviewPort } from "./preview-pane.js";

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
  ports: { items: ports, status, actions, refresh, expose, unexpose },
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
    return (
      <div className="grid place-items-center px-xl py-2xl text-center">
        <PreviewNote title="Previews aren't set up here">
          Commands still run in the terminal.
        </PreviewNote>
      </div>
    );
  if (ports === null && status === "loading")
    return (
      <LoadingState message="Loading exposed ports" size="sm" framed={false} />
    );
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
    <div className="px-xl pb-xl">
      <form
        className="flex items-center justify-end gap-sm"
        aria-label="Expose a port"
        onSubmit={exposeDraft}
      >
        {status === "error" && ports !== null && ports.length > 0 ? (
          <span
            role="status"
            className="mr-auto text-sm text-(--stipe-fg-muted)"
          >
            The list may be out of date.
          </span>
        ) : null}
        {refresh ? (
          <IconButton
            aria-label="Refresh exposed ports"
            title="Refresh exposed ports"
            icon={<RefreshCw />}
            iconSize="sm"
            onClick={() => void refresh()}
          />
        ) : null}
        <label htmlFor={inputId} className="text-sm text-(--stipe-fg-muted)">
          Port
        </label>
        <Input
          id={inputId}
          inputMode="numeric"
          placeholder="5173"
          className="input-sm w-24 font-mono"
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
      </form>
      {(ports === null || ports.length === 0) && pending.length === 0 ? (
        <div className="grid place-items-center py-2xl text-center">
          <PreviewNote
            title={
              status === "error" || status === "unavailable"
                ? "Ports can't be listed right now"
                : "No ports exposed"
            }
            action={
              status === "error" && refresh ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void refresh()}
                >
                  Try again
                </Button>
              ) : null
            }
          >
            Expose a web server's port to preview it and open it in a tab.
          </PreviewNote>
        </div>
      ) : (
        <table className="mt-lg w-full border-collapse [&_td]:border-0 [&_td]:py-0 [&_th]:border-0 [&_th]:py-0">
          <thead>
            <tr>
              <th className={head}>Port</th>
              <th className={head}>From</th>
              <th className={cn(head, "w-28")}>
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
      )}
    </div>
  );
}
