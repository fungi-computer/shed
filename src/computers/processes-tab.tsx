import { EmptyState } from "@fungi.computer/caps/blocks/empty-state";
import { Sigil } from "@fungi.computer/sigils";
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
import {
  Status,
  type StatusTone,
} from "@fungi.computer/caps/components/status";
import { toast } from "@fungi.computer/caps/components/toaster";
import { cn } from "@fungi.computer/caps/lib/cn";
import { reorderKeyAttribute } from "@fungi.computer/caps/lib/reorder-motion";
import { Copy, MoreHorizontal, Rss, Square } from "lucide-react";
import { Option, Schema } from "effect";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { reportCatchFailure, setFailureOnScreen } from "../failure.js";
import { useFailureOnScreen } from "../use-failure-once.js";
import type { ShedData } from "../shed-data.js";
import { formatDuration } from "./computer-model.js";
import { PreviewNote, type PreviewPort } from "./preview-pane.js";

const readPort = Schema.decodeUnknownOption(
  computerPortExposureSchema.fields.port,
);

/** A process's state as a dot tone and one word. */
export type ProcessOutcome = Readonly<{ tone: StatusTone; word: string }>;

/** A process's state as a dot and its word: "running", "exited 1", "stopped". */
/** Exit codes a shell reports after SIGINT, SIGKILL and SIGTERM. */
const stopSignals = new Set([130, 137, 143]);

export function processOutcome(process: ComputerProcess): ProcessOutcome {
  if (process.state === "running") return { tone: "success", word: "running" };
  if (process.state === "uncertain")
    return { tone: "warning", word: "status unknown" };
  if (process.endedReason === "idle-sleep")
    return { tone: "neutral", word: "stopped" };
  if (process.exitCode === null) return { tone: "warning", word: "ended" };
  // Interrupted, killed or terminated: someone stopped it, it didn't fail.
  if (stopSignals.has(process.exitCode))
    return { tone: "neutral", word: "stopped" };
  return {
    tone: process.exitCode === 0 ? "success" : "error",
    word: `exited ${String(process.exitCode)}`,
  };
}

/** Context stays readable in the selected output and compact in its row. */
function processDetails(process: ComputerProcess): string {
  return [
    process.endedReason === "idle-sleep"
      ? "Stopped when the Computer went to sleep"
      : null,
    process.state === "exited" && process.sync === "pending"
      ? "Changes still copying to your files"
      : null,
    process.cwd,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** How long it ran, or has been running. */
function processDuration(process: ComputerProcess, now: number): string {
  const end = process.endedAt ?? (process.state === "running" ? now : null);
  return end === null ? "" : formatDuration((end - process.startedAt) / 1000);
}

/**
 * Background commands on this Computer: start one, see every run with its
 * exit, and read the selected one's output as it arrives. Row actions sit in
 * each row's menu; a failure is a toast.
 */
export function ProcessesTab({
  processes: {
    items: processes,
    loading,
    error,
    fix,
    actions,
    stop,
    start,
    output,
    unavailableReason,
  },
  ports,
  onPreview,
  focusProcess = null,
  active = true,
  placeholder = "Start a background command",
  submitLabel = "Start",
}: {
  processes: ShedData["processes"];
  ports: readonly PreviewPort[] | null;
  onPreview: (port: PreviewPort) => void;
  /** Bring one process into view for a host navigation. */
  focusProcess?: Readonly<{ requestId: string; processId: string }> | null;
  /** This tab is the one on screen; only then does its note stand for the failure. */
  active?: boolean;
  placeholder?: string;
  submitLabel?: string;
}) {
  const [command, setCommand] = useState("");
  const [port, setPort] = useState("");
  const [starting, setStarting] = useState(false);
  const [follow, setFollow] = useState(true);
  const [now, setNow] = useState(() => Date.now());
  const list = useRef<HTMLUListElement>(null);
  const log = useRef<HTMLPreElement>(null);
  const focused = useRef<string | null>(null);
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 30_000);
    return () => {
      clearInterval(timer);
    };
  }, []);
  useEffect(() => {
    if (!focusProcess || focused.current === focusProcess.requestId) return;
    const row = [
      ...(list.current?.querySelectorAll<HTMLElement>(
        `[${reorderKeyAttribute}]`,
      ) ?? []),
    ].find(
      (element) =>
        element.getAttribute(reorderKeyAttribute) === focusProcess.processId,
    );
    if (!row) return;
    focused.current = focusProcess.requestId;
    row.focus();
    output?.select(focusProcess.processId);
  }, [focusProcess, processes, output]);
  const lines = output?.data?.lines ?? null;
  useEffect(() => {
    if (follow && log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [follow, lines]);
  const run = (input: { command: string; cwd?: string; port?: number }) => {
    if (!start) return;
    setStarting(true);
    void Promise.resolve(start(input)).then((started) => {
      setStarting(false);
      if (started) {
        setCommand("");
        setPort("");
      }
    });
  };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = command.trim();
    if (trimmed === "") return;
    if (port.trim() === "") {
      run({ command: trimmed });
      return;
    }
    const decoded = Option.getOrNull(readPort(Number(port)));
    if (decoded === null) {
      toast.error("Use a port from 1 to 65535, or leave it empty.", {
        closeButton: true,
      });
      return;
    }
    run({ command: trimmed, port: decoded });
  };
  // With no list to show, this tab says the failure itself; a toast would say
  // it twice.
  const noteShown = active && processes === null && error !== null;
  // The terminal already says the Computer's state; this note says what it
  // means for this list instead of repeating the sentence.
  const terminalSaysIt = useFailureOnScreen("terminal");
  useEffect(() => {
    setFailureOnScreen("processes", noteShown);
    return () => {
      setFailureOnScreen("processes", false);
    };
  }, [noteShown]);
  const selectedId = output?.processId ?? null;
  const selected =
    output?.data?.process ??
    processes?.find((process) => process.id === selectedId) ??
    null;
  const canStart =
    start !== undefined &&
    unavailableReason === undefined &&
    (error === null || error.reason === "failed");
  const listContent = (() => {
    if (processes === null && loading)
      return (
        <LoadingState message="Loading processes" size="sm" framed={false} />
      );
    if (processes === null && error !== null)
      return (
        <PreviewNote
          title="Can't list processes"
          action={
            fix ? (
              <Button size="sm" variant="outline" onClick={() => void fix()}>
                {error.action === "grant" ? "Allow access" : "Try again"}
              </Button>
            ) : null
          }
        >
          {error.state !== null && terminalSaysIt
            ? error.state === "denied"
              ? "Allowing access lists them here."
              : "Shed lists processes again once your Computer answers."
            : error.message}
        </PreviewNote>
      );
    if (processes === null || processes.length === 0)
      return (
        <div className="flex-1">
          <EmptyState
            variant="list"
            visual={<Sigil name="computer" size={20} />}
            title="Nothing has run yet"
            description={
              canStart
                ? "Start a command above to see its output here."
                : "Commands and their output will appear here."
            }
          />
        </div>
      );
    return (
      <ul
        ref={list}
        aria-label="Processes"
        className="m-0 grid list-none gap-2xs p-0"
      >
        {processes.map((process) => {
          const outcome = processOutcome(process);
          const stopping = actions?.get(process.id) === "stopping";
          const preview =
            process.state === "running" && process.port !== null
              ? ports?.find((port) => port.port === process.port)
              : undefined;
          const isSelected = process.id === selectedId;
          return (
            <li
              key={process.id}
              {...{ [reorderKeyAttribute]: process.id }}
              tabIndex={-1}
              data-process-state={process.state}
              data-process-sync={process.sync}
              className={cn(
                "group grid h-8 cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-x-sm @xl:grid-cols-[6.5rem_minmax(0,1fr)_auto_auto] @xl:gap-x-md rounded-field border-l-2 border-transparent px-sm hover:bg-base-200/70",
                isSelected && "border-secondary bg-base-200/70",
              )}
              onClick={() => {
                output?.select(process.id);
              }}
            >
              <Status
                size="compact"
                tone={outcome.tone}
                label={stopping ? "stopping" : outcome.word}
              />
              <button
                type="button"
                aria-label={`Show output of ${process.command}`}
                aria-pressed={isSelected}
                className="min-w-0 text-left outline-none"
                onClick={(event) => {
                  event.stopPropagation();
                  output?.select(process.id);
                }}
              >
                <span
                  className="block truncate font-mono text-xs leading-4"
                  data-process-command
                >
                  {process.command}
                </span>
                <span
                  title={processDetails(process)}
                  className="block truncate font-mono text-[11px] leading-3 text-(--stipe-fg-muted)"
                >
                  {processDetails(process)}
                </span>
              </button>
              <span className="flex items-center gap-md font-mono text-xs text-(--stipe-fg-muted)">
                {process.port === null ? null : (
                  <span data-process-port>:{process.port}</span>
                )}
                <span>{processDuration(process, now)}</span>
              </span>
              <span
                className="flex items-center"
                onClick={(event) => {
                  event.stopPropagation();
                }}
              >
                {process.state === "running" && stop ? (
                  <IconButton
                    aria-label={`Stop process ${process.command}`}
                    title={stopping ? "Stopping" : "Stop"}
                    icon={<Square />}
                    iconSize="sm"
                    disabled={stopping}
                    // A phone has no hover: Stop lives in the row menu there.
                    className={cn(
                      "hidden opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 @xl:inline-flex",
                      stopping && "opacity-100",
                    )}
                    onClick={() => {
                      void stop(process.id);
                    }}
                  />
                ) : null}
                <DropdownMenu>
                  <DropdownMenuTrigger
                    aria-label={`More for ${process.command}`}
                    className="btn-ghost btn-xs btn-circle caps-icon-button @xl:opacity-0 @xl:group-hover:opacity-100 @xl:group-focus-within:opacity-100 @xl:focus-visible:opacity-100 @xl:data-popup-open:opacity-100"
                  >
                    <MoreHorizontal aria-hidden="true" className="size-4" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent>
                    {process.state === "running" && stop ? (
                      <DropdownMenuItem
                        disabled={stopping}
                        onSelect={() => {
                          void stop(process.id);
                        }}
                      >
                        Stop
                      </DropdownMenuItem>
                    ) : null}
                    {preview ? (
                      <DropdownMenuItem
                        onSelect={() => {
                          onPreview(preview);
                        }}
                      >
                        Preview :{preview.port}
                      </DropdownMenuItem>
                    ) : null}
                    {process.state !== "running" && canStart ? (
                      <DropdownMenuItem
                        onSelect={() => {
                          run(
                            process.cwd === null
                              ? { command: process.command }
                              : { command: process.command, cwd: process.cwd },
                          );
                        }}
                      >
                        Run again
                      </DropdownMenuItem>
                    ) : null}
                    <DropdownMenuItem
                      onSelect={() => {
                        output?.select(process.id);
                      }}
                    >
                      Show output
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </span>
            </li>
          );
        })}
      </ul>
    );
  })();
  const header = selected
    ? `${selected.command} · ${processOutcome(selected).word}`
    : null;
  return (
    <div className="@container h-full min-h-0 px-xl pb-lg">
      <div
        className={cn(
          "grid h-full min-h-0 gap-xl",
          selected &&
            output &&
            "@3xl:grid-cols-[minmax(0,45fr)_minmax(0,55fr)]",
        )}
      >
        <div className="flex min-h-0 flex-col gap-md overflow-auto">
          {unavailableReason ? (
            <p role="status" className="m-0 text-sm">
              {unavailableReason}
            </p>
          ) : null}
          {canStart ? (
            <form
              className="flex items-center gap-sm"
              aria-label="Start a process"
              onSubmit={submit}
            >
              <input
                aria-label="Command"
                name="command"
                autoComplete="off"
                spellCheck={false}
                placeholder={placeholder}
                className="h-8 min-w-0 flex-1 border-0 border-b border-base-300 bg-transparent px-xs font-mono text-xs outline-none placeholder:text-(--stipe-fg-muted) focus:border-secondary"
                value={command}
                disabled={starting}
                onChange={(event) => {
                  setCommand(event.currentTarget.value);
                }}
              />
              <input
                aria-label="Port (optional)"
                name="port"
                inputMode="numeric"
                autoComplete="off"
                placeholder="port"
                className="h-8 w-16 border-0 border-b border-base-300 bg-transparent px-xs font-mono text-xs outline-none placeholder:text-(--stipe-fg-muted) focus:border-secondary"
                value={port}
                disabled={starting}
                onChange={(event) => {
                  setPort(event.currentTarget.value);
                }}
              />
              <Button
                type="submit"
                size="sm"
                variant="outline"
                loading={starting}
                disabled={command.trim() === ""}
              >
                {submitLabel}
              </Button>
            </form>
          ) : null}
          {listContent}
        </div>
        {selected && output ? (
          <section
            aria-label="Process output"
            className="flex min-h-48 flex-col overflow-hidden rounded-box border border-base-300 bg-base-300 shed-log-well"
          >
            <div className="flex h-8 shrink-0 items-center gap-sm px-md font-mono text-xs">
              <span className="min-w-0 flex-1 truncate">{header}</span>
              <IconButton
                aria-label="Follow new output"
                title="Follow new output"
                aria-pressed={follow}
                active={follow}
                icon={<Rss />}
                onClick={() => {
                  setFollow((value) => !value);
                }}
              />
              <IconButton
                aria-label="Copy output"
                title="Copy output"
                icon={<Copy />}
                disabled={!lines || lines.length === 0}
                onClick={() => {
                  void navigator.clipboard
                    .writeText((lines ?? []).join("\n"))
                    .then(
                      () => {
                        toast.success("Copied the output", {
                          id: "output-copied",
                        });
                      },
                      (cause: unknown) => {
                        reportCatchFailure("Could not copy the output", cause);
                      },
                    );
                }}
              />
            </div>
            {processDetails(selected) ? (
              <p className="m-0 px-md pb-xs font-mono text-xs text-(--stipe-fg-muted)">
                {processDetails(selected)}
              </p>
            ) : null}
            {output.loading && !output.data ? (
              <LoadingState size="sm" message="Loading output" framed={false} />
            ) : output.failed ? (
              <div className="grid flex-1 place-items-center gap-sm p-lg text-center">
                <p className="m-0 text-sm text-(--stipe-fg-muted)">
                  The output couldn't be read.
                </p>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void output.retry()}
                >
                  Read the output again
                </Button>
              </div>
            ) : (
              <pre
                ref={log}
                className="m-0 min-h-0 flex-1 overflow-auto whitespace-pre-wrap break-all px-md pb-md font-mono text-xs"
              >
                {output.data?.truncated ? (
                  <span className="block text-(--stipe-fg-muted)">
                    Showing the most recent output.
                  </span>
                ) : null}
                {lines && lines.length > 0
                  ? lines.join("\n")
                  : selected.state === "exited"
                    ? "Finished without output."
                    : "No output yet."}
              </pre>
            )}
          </section>
        ) : null}
      </div>
    </div>
  );
}
