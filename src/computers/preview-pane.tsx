import type {
  ComputerPorts,
  ComputerProcess,
} from "@fungi.computer/agar/computer";
import { Button } from "@fungi.computer/caps/components/button";
import { IconButton } from "@fungi.computer/caps/components/icon-button";
import { LoadingState } from "@fungi.computer/caps/blocks/loading-state";
import { Select } from "@fungi.computer/caps/components/select";
import { ExternalLink, RefreshCw } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { ComputerPortsStatus } from "../shed-ports.js";

export type PreviewPort = ComputerPorts["ports"][number];

/** "5173 · pnpm dev": the port and the running command that serves it. */
function portLabel(
  port: number,
  processes: readonly ComputerProcess[] | null,
): string {
  const command = processes?.find(
    (process) => process.state === "running" && process.port === port,
  )?.command;
  return command ? `${String(port)} · ${command}` : String(port);
}

/**
 * The Computer's web app, front and centre: one borderless line to pick a
 * port and reload or pop out, then the frame flush with the page. When there
 * is nothing to show, one quiet line says why and offers the next step.
 */
export function PreviewPane({
  ports,
  status,
  processes,
  port,
  onPortChange,
  onExpose,
  quiet,
  silent = null,
  failure = null,
}: {
  ports: readonly PreviewPort[] | null;
  status: ComputerPortsStatus;
  processes: readonly ComputerProcess[] | null;
  /** The chosen port; the first exposed port when none is chosen. */
  port: number | null;
  onPortChange: (port: number) => void;
  /** Go where a port can be exposed. */
  onExpose?: (() => void) | undefined;
  /** A state that replaces the frame, such as a sleeping Computer. */
  quiet?: ReactNode;
  /**
   * The terminal already says why nothing can be shown, so this pane keeps to
   * one dimmed line of what it waits for.
   */
  silent?: string | null;
  /** Why the ports cannot be listed, when listing failed. */
  failure?: string | null;
}) {
  const [revision, setRevision] = useState(0);
  const preview =
    ports?.find((item) => item.port === port) ?? ports?.[0] ?? null;
  if (silent !== null)
    return (
      <PreviewQuiet>
        {silent === "" ? null : (
          <p className="m-0 text-sm text-(--stipe-fg-muted) opacity-60">
            {silent}
          </p>
        )}
      </PreviewQuiet>
    );
  if (quiet) return <PreviewQuiet>{quiet}</PreviewQuiet>;
  if (status === "not-configured")
    return (
      <PreviewQuiet>
        <PreviewNote title="Previews aren't set up here">
          Commands still run in the terminal.
        </PreviewNote>
      </PreviewQuiet>
    );
  if (ports === null && status === "loading")
    return (
      <PreviewQuiet>
        <LoadingState message="Loading previews" size="sm" framed={false} />
      </PreviewQuiet>
    );
  if (preview === null)
    return (
      <PreviewQuiet>
        <PreviewNote
          title={
            status === "error" || status === "unavailable"
              ? "Previews can't be listed right now"
              : "Nothing to preview yet"
          }
          action={
            onExpose && status !== "unavailable" && failure === null ? (
              <Button size="sm" variant="outline" onClick={onExpose}>
                Expose a port
              </Button>
            ) : null
          }
        >
          {failure ??
            "Start a web server, then expose its port to see it here."}
        </PreviewNote>
      </PreviewQuiet>
    );
  const open = () => {
    window.open(preview.previewUrl, "_blank", "noopener,noreferrer");
  };
  return (
    <div
      className="flex h-full min-h-0 flex-col"
      data-preview-port={preview.port}
    >
      <div
        className="flex h-8 shrink-0 items-center gap-md px-xl"
        data-row="preview-toolbar"
      >
        <div className="w-64 min-w-0 shrink">
          <Select
            aria-label="Preview port"
            className="select-sm font-mono"
            value={String(preview.port)}
            onChange={(event) => {
              onPortChange(Number(event.currentTarget.value));
            }}
          >
            {(ports ?? []).map((item) => (
              <option key={item.port} value={item.port}>
                {portLabel(item.port, processes)}
              </option>
            ))}
          </Select>
        </div>
        <span className="flex-1" />
        <IconButton
          aria-label="Reload preview"
          title="Reload preview"
          icon={<RefreshCw />}
          iconSize="sm"
          onClick={() => {
            setRevision((value) => value + 1);
          }}
        />
        <IconButton
          aria-label="Open preview in a new tab"
          title="Open preview in a new tab"
          icon={<ExternalLink />}
          iconSize="sm"
          onClick={open}
        />
      </div>
      {preview.openMode === "external-only" ? (
        <PreviewQuiet>
          <PreviewNote
            title="This preview opens in its own tab"
            action={
              <Button size="sm" variant="outline" onClick={open}>
                Open preview
              </Button>
            }
          >
            Its host doesn't allow it inside Shed.
          </PreviewNote>
        </PreviewQuiet>
      ) : (
        // The App fills the pane, flush with the page: no card around it.
        <div className="flex min-h-0 flex-1 overflow-hidden bg-base-100">
          <iframe
            key={`${String(preview.port)}:${String(revision)}`}
            className="shed-preview-frame block h-full w-full border-0 bg-transparent"
            sandbox="allow-scripts allow-same-origin allow-popups"
            src={preview.previewUrl}
            title={`Preview · port ${String(preview.port)}`}
          />
        </div>
      )}
    </div>
  );
}

function PreviewQuiet({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-8 items-center px-xl py-xs" data-preview-quiet>
      {children}
    </div>
  );
}

/** A quiet one-line state: what is so, one sentence, at most one action. */
export function PreviewNote({
  title,
  children,
  action,
}: {
  title: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <p
      className="m-0 flex flex-wrap items-center gap-x-sm gap-y-xs text-sm text-(--stipe-fg-muted)"
      role="status"
    >
      <span>
        {title}
        {children ? <>. {children}</> : null}
      </span>
      {action}
    </p>
  );
}
