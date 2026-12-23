import { ChevronDown, ChevronUp, Square } from "lucide-react";
import type { AppError } from "@fungi.computer/agar";
import type { ComputerProcess } from "@fungi.computer/agar/computer";
import { Button } from "@fungi.computer/caps/components/button";
import { Input } from "@fungi.computer/caps/components/input";
import { InputGroup } from "@fungi.computer/caps/components/input-group";
import { Status } from "@fungi.computer/caps/components/status";
import { toast } from "@fungi.computer/caps/components/toaster";
import { reportCatchFailure } from "../failure.js";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { useQuery } from "@tanstack/react-query";
import { useReportFailureOnce } from "../use-failure-once.js";
import type { ComputerProcessLogs } from "@fungi.computer/agar/computer";
import type { UseQueryOptions } from "@tanstack/react-query";
import type { ShedData } from "../shed-data.js";
import { formatDuration } from "./computer-model.js";
import { processOutcome } from "./processes-tab.js";

/** How long it ran or has been running, or that nobody can say. */
function ranFor(process: ComputerProcess, now: number): string {
  if (process.state === "uncertain") return "status unknown";
  if (process.endedAt === null)
    return `running ${formatDuration(Math.max(0, now - process.startedAt) / 1000)}`;
  return formatDuration((process.endedAt - process.startedAt) / 1000);
}

/** The clock a running row's elapsed time reads; it ticks only while one runs. */
function useNow(ticking: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!ticking) return;
    setNow(Date.now());
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => {
      clearInterval(timer);
    };
  }, [ticking]);
  return now;
}

/** Each expanded command observes its own retained output, including while it runs. */
function CommandOutput({
  options,
  process,
}: {
  options: UseQueryOptions<ComputerProcessLogs, AppError>;
  process: ComputerProcess;
}) {
  const query = useQuery(options);
  useReportFailureOnce(
    "process-output",
    "Could not read command output",
    query,
    process.id,
  );
  return (
    <OutputLines
      text={
        query.data?.lines.length
          ? query.data.lines.join("\n")
          : query.isPending
            ? "Reading output…"
            : query.isError
              ? "Could not read command output."
              : process.state === "running"
                ? "No output yet."
                : process.state === "uncertain"
                  ? "No output reported."
                  : "No output."
      }
    />
  );
}

/** Command output that follows its tail, as a terminal would. */
function OutputLines({ text }: { text: string }) {
  const pre = useRef<HTMLPreElement>(null);
  useLayoutEffect(() => {
    const element = pre.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [text]);
  return (
    <pre
      ref={pre}
      className="m-0 max-h-48 overflow-auto whitespace-pre-wrap [overflow-wrap:anywhere]"
    >
      {text}
    </pre>
  );
}

/** The finished command's exit, said once under its output. */
function exitWord(process: ComputerProcess): string {
  const outcome = processOutcome(process);
  return process.exitCode === null || outcome.word === "stopped"
    ? `${outcome.word.charAt(0).toUpperCase()}${outcome.word.slice(1)}`
    : `Exit ${String(process.exitCode)}`;
}

/** The newest commands shown before "Show older"; the rest wait one click away. */
const RECENT = 8;

/**
 * Commands for a host with no terminal: an input that stays put, Run, and
 * the commands that ran with their exits, newest first. Each command runs on
 * its own without live input; a running one can be stopped.
 */
export function CommandRunner({
  previews,
  processes: {
    items: processes,
    start,
    stop,
    actions,
    output,
    check,
    unavailableReason,
  },
}: {
  /** Whether this host can show a web server's port in Shed. */
  previews: boolean;
  processes: ShedData["processes"];
}) {
  const [command, setCommand] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [checking, setChecking] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  // Up and Down walk earlier commands, newest first, like a shell's history.
  const [recall, setRecall] = useState<number | null>(null);
  const history = [
    ...new Set((processes ?? []).map((process) => process.command)),
  ];
  const walk = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    if (history.length === 0) return;
    event.preventDefault();
    const next =
      event.key === "ArrowUp"
        ? Math.min((recall ?? -1) + 1, history.length - 1)
        : recall === null || recall === 0
          ? null
          : recall - 1;
    setRecall(next);
    setCommand(next === null ? "" : (history[next] ?? ""));
  };
  const [running, setRunning] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = command.trim();
    if (trimmed === "") {
      toast.info("Type a command first.", { id: "empty-command" });
      input.current?.focus();
      return;
    }
    if (!start) return;
    setRunning(true);
    void Promise.resolve(start({ command: trimmed })).then((started) => {
      setRunning(false);
      if (started) {
        setCommand("");
        setRecall(null);
        // The new run lands at the top; bring it into view under the box.
        if (list.current) list.current.scrollTop = 0;
      }
    });
  };
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set());
  const latest = output?.processId;
  useEffect(() => {
    if (latest) setOpened((ids) => new Set([...ids, latest]));
  }, [latest]);
  useEffect(() => {
    // The Computer bounds retained history. Keep a just-started command while
    // its first inventory snapshot catches up, and forget expired row IDs.
    const retained = new Set(processes?.map((process) => process.id));
    if (latest) retained.add(latest);
    setOpened((ids) => {
      const remaining = [...ids].filter((id) => retained.has(id));
      return remaining.length === ids.size ? ids : new Set(remaining);
    });
  }, [processes, latest]);
  const now = useNow(
    processes?.some((process) => process.state === "running") === true,
  );
  return (
    <div
      ref={list}
      className="flex min-h-0 w-full min-w-0 flex-col overflow-x-hidden overflow-y-auto bg-inherit px-xl pb-md"
    >
      <form
        className="sticky top-0 z-10 flex items-center gap-sm bg-inherit py-sm"
        aria-label="Run a command"
        onSubmit={submit}
      >
        <InputGroup className="font-mono">
          <Input
            ref={input}
            aria-label="Command"
            name="command"
            autoComplete="off"
            spellCheck={false}
            placeholder="Type a command"
            className="input-sm font-mono"
            value={command}
            disabled={running || !start || unavailableReason !== undefined}
            onKeyDown={walk}
            onChange={(event) => {
              setCommand(event.currentTarget.value);
              setRecall(null);
            }}
          />
          <Button
            type="submit"
            size="sm"
            variant="outline"
            loading={running}
            disabled={!start || unavailableReason !== undefined}
          >
            Run
          </Button>
        </InputGroup>
      </form>
      <p className="m-0 pb-sm text-xs text-(--stipe-fg-muted)">
        {previews
          ? "Each command runs on its own, without live input. A hosted Computer adds a full terminal."
          : "Each command runs on its own, without live input. Shed can't preview a web server or list ports here; a hosted Computer adds both, and a full terminal."}{" "}
        Select a command
        <span className="pointer-coarse:hidden">, or press ↑,</span> to put it
        back in the box.
      </p>
      {processes?.some((process) => process.state === "uncertain") ? (
        <p
          role="status"
          className="m-0 flex flex-wrap items-baseline gap-x-sm pb-sm text-xs"
        >
          <span>
            Shed can't confirm what some commands are doing. They may still be
            running.
          </span>
          {check ? (
            <button
              type="button"
              className="text-(--stipe-fg-muted) underline underline-offset-2 hover:text-base-content disabled:no-underline h-8"
              disabled={checking}
              onClick={() => {
                setChecking(true);
                void check()
                  .then((result) => {
                    const id = "check-commands";
                    if (result === "confirmed")
                      toast.success("Every command's state is confirmed.", {
                        id,
                      });
                    else if (result === "unknown")
                      toast.info(
                        "Still can't confirm some commands. Stop any you don't need.",
                        { id },
                      );
                    // A failed refresh is reported by the process query.
                  })
                  .catch((cause: unknown) => {
                    reportCatchFailure("Could not check commands", cause);
                  })
                  .finally(() => {
                    setChecking(false);
                  });
              }}
            >
              {checking ? "Checking…" : "Check again"}
            </button>
          ) : null}
        </p>
      ) : null}
      {processes && processes.length > 0 ? (
        <ul
          aria-label="Commands that ran"
          className="m-0 grid w-full max-w-4xl min-w-0 list-none grid-cols-[minmax(0,1fr)] p-0"
        >
          {(showAll ? processes : processes.slice(0, RECENT)).map((process) => {
            const outcome = processOutcome(process);
            const live = process.state === "running";
            // A command whose state is unknown may still run, so it keeps Stop.
            const stoppable = live || process.state === "uncertain";
            const stopping = actions?.get(process.id) === "stopping";
            return (
              <li key={process.id} data-process-state={process.state}>
                <div className="flex h-8 items-center gap-x-md font-mono text-xs">
                  {/* A running command pulses so it never reads as done. */}
                  <Status
                    size="compact"
                    tone={live ? "info" : outcome.tone}
                    motion={live ? "pulse" : "none"}
                    className={
                      outcome.word === "stopped" ? "opacity-50" : undefined
                    }
                  />
                  {/* Selecting a command puts it back in the box to edit or
                      run, so a phone without an Up key can rerun it too. */}
                  <button
                    type="button"
                    className="min-w-0 flex-1 basis-24 py-xs text-left hover:underline h-8"
                    title={process.command}
                    aria-label={`Edit again: ${process.command}`}
                    onClick={() => {
                      setCommand(process.command);
                      setRecall(null);
                      input.current?.focus();
                    }}
                  >
                    {/* The full command stays in its tooltip and editable draft. */}
                    <span className="block truncate">{process.command}</span>
                  </button>
                  {/* Status and actions stay beside the bounded command list. */}
                  <span className="ml-auto flex shrink-0 items-center gap-x-sm">
                    <span className="text-(--stipe-fg-muted)">
                      {/* The words carry the state, so colour is never alone. */}
                      {live || process.state === "uncertain"
                        ? ranFor(process, now)
                        : outcome.tone === "success"
                          ? `done ${ranFor(process, now)}`
                          : `${outcome.word} ${ranFor(process, now)}`}
                    </span>
                    {stoppable && stop ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        type="button"
                        aria-label={`Stop ${process.command}`}
                        disabled={stopping}
                        onClick={() => {
                          void stop(process.id);
                        }}
                      >
                        <Square
                          className="size-3 sm:hidden"
                          aria-hidden="true"
                        />
                        <span className="hidden sm:inline">
                          {stopping ? "Stopping…" : "Stop"}
                        </span>
                      </Button>
                    ) : null}
                    {output ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        type="button"
                        aria-label={`${opened.has(process.id) ? "Hide" : "Show"} output of ${process.command}`}
                        onClick={() => {
                          setOpened((ids) => {
                            const next = new Set(ids);
                            if (next.has(process.id)) next.delete(process.id);
                            else next.add(process.id);
                            return next;
                          });
                        }}
                      >
                        {opened.has(process.id) ? (
                          <ChevronUp
                            className="size-4 sm:hidden"
                            aria-hidden="true"
                          />
                        ) : (
                          <ChevronDown
                            className="size-4 sm:hidden"
                            aria-hidden="true"
                          />
                        )}
                        <span className="hidden sm:inline">
                          {opened.has(process.id)
                            ? "Hide output"
                            : "Show output"}
                        </span>
                      </Button>
                    ) : null}
                  </span>
                </div>
                {opened.has(process.id) && output ? (
                  <section
                    aria-label="Process output"
                    className="mb-xs grid gap-xs rounded-box bg-base-300 p-md font-mono text-xs shed-log-well"
                  >
                    <span className="whitespace-pre-wrap [overflow-wrap:anywhere] text-(--stipe-fg-muted)">
                      $ {process.command}
                    </span>
                    <CommandOutput
                      process={process}
                      options={output.query(process.id)}
                    />
                    {process.state === "running" ? null : (
                      <span className="text-(--stipe-fg-muted)">
                        {exitWord(process)}
                      </span>
                    )}
                  </section>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
      {processes && processes.length > RECENT ? (
        <button
          type="button"
          className="mt-xs self-start py-xs text-xs text-(--stipe-fg-muted) underline decoration-base-300 underline-offset-2 hover:text-base-content hover:decoration-current h-8"
          onClick={() => {
            setShowAll((all) => !all);
          }}
        >
          {showAll
            ? "Show fewer"
            : `Show ${String(processes.length - RECENT)} older`}
        </button>
      ) : null}
    </div>
  );
}
