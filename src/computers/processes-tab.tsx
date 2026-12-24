import { EmptyState } from "@fungi.computer/caps/blocks/empty-state";
import { Sigil } from "@fungi.computer/sigils";
import {
  computerPortExposureSchema,
  type ComputerProcess,
} from "@fungi.computer/agar/computer";
import { LoadingState } from "@fungi.computer/caps/blocks/loading-state";
import { Button } from "@fungi.computer/caps/components/button";
import { Input } from "@fungi.computer/caps/components/input";
import { InputGroup } from "@fungi.computer/caps/components/input-group";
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
import type { ShedData, ShedProcessCommand } from "../shed-data.js";
import { formatDuration } from "./computer-model.js";
import { type PreviewPort } from "./preview-pane.js";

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
    refresh,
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
  placeholder = "Background command",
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
  const run = async (input: ShedProcessCommand): Promise<boolean> => {
    if (!start || !canStart || starting) return false;
    setStarting(true);
    const started = await start(input);
    setStarting(false);
    return started;
  };
  const runDraft = (input: ShedProcessCommand) => {
    void run(input).then((started) => {
      if (!started) return;
      setCommand("");
      setPort("");
    });
  };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = command.trim();
    if (trimmed === "") return;
    if (port.trim() === "") {
      runDraft({ command: trimmed });
      return;
    }
    const decoded = Option.getOrNull(readPort(Number(port)));
    if (decoded === null) {
      toast.error("Use a port from 1 to 65535, or leave it empty.", {
        closeButton: true,
      });
      return;
    }
    runDraft({ command: trimmed, port: decoded });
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
  const recover = fix ?? (error?.action === "retry" ? refresh : undefined);
  const terminalOwnsFailure = error?.state != null && terminalSaysIt;
  const selectedId = output?.processId ?? null;
  const selected =
    output?.data?.process ??
    processes?.find((process) => process.id === selectedId) ??
    null;
  const canStart =
    start !== undefined &&
    unavailableReason === undefined &&
    (error === null || error.reason === "failed");
  const folderCounts = new Map<string, number>();
  for (const process of processes ?? [])
    if (process.cwd !== null)
      folderCounts.set(process.cwd, (folderCounts.get(process.cwd) ?? 0) + 1);
  const commonFolder =
    [...folderCounts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const listContent = (() => {
    if (processes === null && loading)
      return (
        <LoadingState message="Loading processes" size="sm" framed={false} />
      );
    if (processes === null && error !== null)
      return (
        <EmptyState
          variant="list"
          title="Can't list processes"
          className="min-h-0 flex-1"
          actions={
            recover && !terminalOwnsFailure ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => void recover()}
              >
                {error.action === "grant" ? "Allow access" : "Try again"}
              </Button>
            ) : null
          }
          description={
            error.state !== null && terminalSaysIt
              ? error.state === "denied"
                ? "Allowing access lists them here."
                : "Shed lists processes again once your Computer answers."
              : error.message
          }
        />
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
      <ul ref={list} aria-label="Processes" className="m-0 grid list-none p-0">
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
                "group grid h-8 cursor-pointer grid-cols-[auto_minmax(0,1fr)_3.5rem_4rem_1.5rem] items-center gap-x-xs @xl:grid-cols-[4.5rem_minmax(0,1fr)_3.5rem_4rem_3rem] @xl:gap-x-sm rounded-field border-l-2 border-transparent px-sm hover:bg-base-200/70",
                isSelected && "border-secondary bg-base-200/70",
              )}
              onClick={() => {
                output?.select(process.id);
              }}
            >
              <Status
                size="compact"
                tone={outcome.tone}
                label={
                  <span className="sr-only @xl:not-sr-only">
                    {stopping ? "stopping" : outcome.word}
                  </span>
                }
                title={[outcome.word, processDetails(process)]
                  .filter(Boolean)
                  .join(" · ")}
                className="min-w-0 text-[11px]"
              />
              <button
                type="button"
                aria-label={`Show output of ${process.command}`}
                aria-pressed={isSelected}
                className="flex h-full min-w-0 items-center justify-between gap-sm text-left outline-none"
                title={processDetails(process)}
                aria-description={processDetails(process)}
                onClick={(event) => {
                  event.stopPropagation();
                  output?.select(process.id);
                }}
              >
                <span
                  className="min-w-0 truncate font-mono text-[13px] leading-4"
                  data-process-command
                >
                  {process.command}
                </span>
                {process.cwd !== null && process.cwd !== commonFolder ? (
                  <span className="max-w-[40%] truncate font-mono text-xs text-(--stipe-fg-muted)">
                    {process.cwd}
                  </span>
                ) : null}
              </button>
              <span
                className="text-right font-mono text-xs text-(--stipe-fg-muted)"
                data-process-port
              >
                {process.port === null ? "—" : `:${String(process.port)}`}
              </span>
              <span className="text-right font-mono text-xs text-(--stipe-fg-muted)">
                {processDuration(process, now) || "—"}
              </span>
              <span
                className="flex w-6 items-center justify-end @xl:w-12"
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
                          // The same run again: its folder and its port too.
                          const again: ShedProcessCommand = {
                            command: process.command,
                          };
                          if (process.cwd !== null) again.cwd = process.cwd;
                          if (process.port !== null) again.port = process.port;
                          void run(again);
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
          "grid h-full min-h-0 gap-sm",
          selected && output
            ? "grid-rows-[auto_minmax(0,1fr)] @3xl:grid-rows-1 @3xl:grid-cols-[minmax(0,45fr)_minmax(0,55fr)]"
            : "grid-rows-1",
        )}
      >
        <div className="flex min-h-0 flex-col gap-sm overflow-auto py-sm">
          {unavailableReason ? (
            <p role="status" className="m-0 text-sm">
              {unavailableReason}
            </p>
          ) : null}
          {start !== undefined && unavailableReason === undefined ? (
            <form
              className="min-w-0"
              aria-label="Start a process"
              onSubmit={submit}
            >
              <InputGroup className="font-mono">
                <Input
                  aria-label="Command"
                  name="command"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={placeholder}
                  className="input-sm font-mono"
                  value={command}
                  disabled={starting || !canStart}
                  onChange={(event) => {
                    setCommand(event.currentTarget.value);
                  }}
                />
                <Input
                  aria-label="Port (optional)"
                  name="port"
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="port"
                  className="input-sm max-w-20 font-mono pointer-coarse:max-w-24"
                  value={port}
                  disabled={starting || !canStart}
                  onChange={(event) => {
                    setPort(event.currentTarget.value);
                  }}
                />
                <Button
                  type="submit"
                  variant="outline"
                  size="sm"
                  loading={starting}
                  disabled={!canStart || command.trim() === ""}
                >
                  {submitLabel}
                </Button>
              </InputGroup>
            </form>
          ) : null}
          {listContent}
        </div>
        {selected && output ? (
          <section
            aria-label="Process output"
            className="flex min-h-48 flex-col overflow-hidden rounded-box border border-base-300 bg-base-300 shed-log-well @3xl:mt-sm"
          >
            <div className="flex h-8 shrink-0 items-center gap-sm px-md font-mono text-xs">
              <span className="min-w-0 flex-1 truncate">{header}</span>
              <IconButton
                aria-label="Follow new output"
                title="Follow new output"
                aria-pressed={follow}
                variant={follow ? "outline" : "ghost"}
                className="text-(--stipe-fg-muted)"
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
              <LoadingState
                className="px-md"
                size="sm"
                message="Loading output"
                framed={false}
              />
            ) : output.failed && !lines?.length ? (
              <EmptyState
                variant="list"
                title="Output couldn't be read"
                className="min-h-0 flex-1"
                description="Try reading this process's output again."
                actions={
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void output.retry()}
                  >
                    Try again
                  </Button>
                }
              />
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
            {output.failed && lines?.length ? (
              <div className="flex items-center gap-sm px-md pb-sm text-xs text-(--stipe-fg-muted)">
                Newer output couldn't be read.
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => void output.retry()}
                >
                  Try again
                </Button>
              </div>
            ) : null}
          </section>
        ) : null}
      </div>
    </div>
  );
}
