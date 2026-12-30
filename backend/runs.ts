import * as z from "zod";
import { appComputerNamedRefusalSchema } from "@fungi.computer/agar/computer-contracts";
import { Hex } from "effect/encoding";
import type { HostActor } from "@fungi.computer/puffball/app-method-runtime";
import { resolvedGitAccessSchema } from "@fungi.computer/braid/git-access";
import {
  AppMethodRefusal,
  pending,
} from "@fungi.computer/agar/backend-definition";
import type { WhistleJsonValue } from "@fungi.computer/whistle";
import {
  appComputerExecutionBudget,
  computerProcessSchema,
  computerOperationResultSchema,
  maximumProcessRecords,
  processStartInputSchema,
  processListOutputSchema,
  processKillOutputSchema,
  type processIdInputSchema,
  type ComputerProcess,
} from "@fungi.computer/computer-contract";
import type { ShedProcessRecord } from "./observation.js";
import {
  lightCommandRefusalSchema,
  lightCommandResultSchema,
  runCommandInputSchema,
  runCommandResultSchema,
  shedComputerRefusalSchema,
} from "../src/light-shell/run-command-contract.js";

const processInputSchema = processStartInputSchema.omit({
  requestId: true,
  requestScope: true,
});
/**
 * The caller's replay key when the host supplies none, as for an external key
 * over MCP or HTTP. A host-attested key always wins.
 */
export const shedRequestIdSchema = processStartInputSchema.shape.requestId;
export const shedRunInputSchema = processInputSchema
  .omit({ port: true })
  .extend({
    gitAccess: resolvedGitAccessSchema.optional(),
    requestId: shedRequestIdSchema.optional(),
  });
export const shedStartInputSchema = processInputSchema.extend({
  gitAccess: resolvedGitAccessSchema.optional(),
  requestId: shedRequestIdSchema.optional(),
});
export type ShedStartInput = z.output<typeof shedStartInputSchema>;
export type ShedRunInput = z.output<typeof shedRunInputSchema>;

/** Facet-owned records associate one trusted logical call with one native process. */
export type ShedSql = {
  exec(
    query: string,
    ...values: (string | number | null)[]
  ): { toArray(): unknown[] };
};
export type ShedComputer = Readonly<{
  processStart(input: {
    command: string;
    cwd?: string | undefined;
    port?: number | undefined;
    requestId?: string | undefined;
  }): Promise<z.core.util.JSONType>;
  processes(input: Record<string, never>): Promise<z.core.util.JSONType>;
}>;
/** Restart also signals the process it replaces. */
type ShedRestartComputer = ShedComputer &
  Readonly<{
    processKill(
      input: z.output<typeof processIdInputSchema>,
    ): Promise<z.core.util.JSONType>;
  }>;

const bindingNotGranted = z.object({
  code: z.literal("binding_not_granted"),
});

/** Keep plain method contracts fixed; only the light shell asks for named causes. */
export async function computerCall(
  call: () => Promise<WhistleJsonValue>,
  { named = false }: Readonly<{ named?: boolean }> = {},
): Promise<WhistleJsonValue> {
  try {
    const reply = await call();
    return !named && appComputerNamedRefusalSchema.safeParse(reply).success
      ? { error: "unavailable" }
      : reply;
  } catch (cause) {
    if (!bindingNotGranted.safeParse(cause).success) throw cause;
    return shedComputerRefusalSchema.parse({ error: "not_granted" });
  }
}

const rowSchema = z.strictObject({
  requestKey: z.string(),
  computerId: z.string(),
  command: z.string(),
  cwd: z.string().nullable(),
  processId: z.string().nullable(),
  phase: z.enum(["starting", "running", "exited"]),
  startedAt: z.number().int().nullable(),
  exitCode: z.number().int().nullable(),
  logPath: z.string(),
  gitAccess: z.string().nullable(),
  /**
   * The declared port: 0 when the process declared none, null for a row written
   * before ports were recorded, which cannot be restarted.
   */
  port: z.number().int().nonnegative().nullable(),
  /** The process this one restarted, when it is a restart. */
  parentId: z.string().nullable(),
  /**
   * When Shed signalled this process to stop for its caller, null for a row
   * written before stops were recorded and for a process nobody stopped.
   */
  stoppedAt: z.number().int().nullable(),
});
type Mode = "start" | "run" | "restart";
export const shedRunCommandInputSchema = runCommandInputSchema.extend({
  gitAccess: resolvedGitAccessSchema.optional(),
});
export type ShedRunCommandInput = z.output<typeof shedRunCommandInputSchema>;
export type ShedRunCommandResult = z.output<typeof runCommandResultSchema>;

/**
 * What to do about a command that outlived an App's wait. An Agent starts it
 * with its own Computer tool: a host refuses it an App's `start`.
 */
function longCommandMessage(caller: HostActor["kind"]): string {
  return `This is taking longer than an App can wait. Start it in the background ${
    caller === "agent"
      ? "with start_process, then check on it with wait_process."
      : "with start, then read its output with logs."
  }`;
}

/**
 * Why a command's outcome is unknown, as one closed set of plain sentences.
 * The Computer's recorded cause can hold addresses and runtime text, so it
 * only selects a sentence and is never repeated; its own log keeps it whole.
 */
function unknownOutcomeReason(cause: string | undefined): string {
  if (
    cause?.startsWith("The Computer restarted while this command was running")
  )
    return "The Computer restarted while this command was running";
  if (cause?.startsWith("the Computer did not wake"))
    return "The Computer did not start";
  if (/Workspace(?:PreDispatch)?TransportError/u.test(cause ?? ""))
    return "The connection to the Computer failed";
  return "This command has no result, and the reason isn't known";
}

const noMachine =
  "The command did not start because this host has no machine for its Computers";

/** What a command without output tells its Agent and the person in Shed. */
function missingOutput(
  reply: Pick<
    z.output<typeof computerOperationResultSchema>,
    "status" | "cause"
  >,
): string {
  switch (reply.status) {
    case "accepted":
    case "running":
      return "This command is still running, so it has no output yet. Don't run it again.";
    case "succeeded":
    case "failed":
      return "This command finished, but its output is no longer kept.";
    case "unknown":
    case "expired":
      if (reply.cause?.startsWith(noMachine)) return `${noMachine}.`;
      return `${unknownOutcomeReason(reply.cause)}. The command may or may not have run, so check before running it again.`;
  }
}

// Git's own lines for a refusal: a ref it would not move, and the sentence a
// host sends a job whose access ended.
const refusedRef =
  /^ ! \[(?:remote )?rejected\] +(?:\S+ -> )?(\S+) \((.+)\)\s*$/mu;
const endedAccess = /^remote: (This workflow can no longer .+?)\s*$/mu;

// Git's own lines for a repository it could not finish talking to. They carry
// URLs, so only the status is ever repeated.
const httpStatus =
  /^(?:fatal: unable to access .*returned error: |error: RPC failed; HTTP )(\d{3})\b/mu;
const signInRefused =
  /^fatal: (?:Authentication failed for |could not read (?:Username|Password) for )/mu;
const repositoryMissing = /^fatal: repository .+ not found\s*$/mu;
const connectionLost =
  /^(?:fatal: unable to access |error: RPC failed; |fatal: the remote end hung up|send-pack: unexpected disconnect|fatal: Could not read from remote repository)/mu;

/** Why Git did not get through to a repository, as one plain sentence. */
function gitFailure(stderr: string): string | null {
  const status = httpStatus.exec(stderr)?.[1];
  const reason =
    status !== undefined
      ? `the repository's server answered HTTP ${status}`
      : signInRefused.test(stderr)
        ? "the repository refused the sign-in"
        : repositoryMissing.test(stderr)
          ? "the repository was not found"
          : connectionLost.test(stderr)
            ? "the connection to the repository failed"
            : null;
  return reason === null
    ? null
    : `Git failed: ${reason}. Commits this step made may not have been pushed, so check the branch before running it again.`;
}

/** A job prints what it likes, so no address or credential is repeated. */
const withoutSecrets = (said: string) =>
  said
    .replace(/[a-z][a-z0-9+.-]*:\/\/[^\s'"()<>]+/giu, "[address]")
    .replace(/[^\s'"()<>]+@[^\s'"()<>]+/gu, "[address]")
    .replace(/\b(Bearer|Basic|token)[ :=]+\S+/giu, "$1 [redacted]")
    .replace(/\bwgp\.\S+/gu, "[redacted]")
    .slice(0, 400);

/** Why Git was refused, in the words the job itself was answered; else null. */
function gitRefusal(stdout: string, stderr: string): string | null {
  for (const said of [stderr, stdout]) {
    const ref = refusedRef.exec(said);
    if (ref?.[1] !== undefined && ref[2] !== undefined)
      return withoutSecrets(
        `Git refused the push to ${ref[1]}: ${ref[2].replace(/\.$/u, "")}.`,
      );
    const ended = endedAccess.exec(said)?.[1];
    if (ended !== undefined) return withoutSecrets(ended);
  }
  return null;
}

export type ExecComputer = Readonly<{
  exec(
    input: Omit<ShedRunCommandInput, "gitAccess">,
  ): Promise<WhistleJsonValue>;
}>;
export type CommandCaller = Readonly<{
  kind: HostActor["kind"];
  workflowStep: boolean;
}>;

/**
 * One execution body for both methods. A Workflow's gitAccess is identity
 * only; credentials and native admission stay with the trusted host.
 */
async function shedExec(
  input: ShedRunCommandInput,
  computer: ExecComputer,
  caller: CommandCaller,
  named: boolean,
): Promise<z.output<typeof lightCommandResultSchema>> {
  const exec: Omit<ShedRunCommandInput, "gitAccess"> = {
    command: input.command,
    timeoutMs: input.timeoutMs,
  };
  if (input.cwd !== undefined) exec.cwd = input.cwd;
  const reply = z
    .union([computerOperationResultSchema, lightCommandRefusalSchema])
    .parse(await computerCall(() => computer.exec(exec), { named }));
  if ("error" in reply)
    return reply.error === "timeout"
      ? { error: reply.error, message: longCommandMessage(caller.kind) }
      : reply;
  // A Workflow step keeps its refusal, so a run never goes on as if the command
  // had ended. Everyone else reads why in stderr, where the Computer puts its
  // own "did not start".
  if (reply.output === null) {
    if (caller.workflowStep) return { error: "output_unavailable" };
    return {
      stdout: "",
      stderr: missingOutput(reply),
      exitCode: -1,
      stdoutTruncated: false,
      stderrTruncated: false,
    };
  }
  const { stdout, stderr, exitCode, truncated } = reply.output;
  // A Git step the host refused, or that could not reach its repository, has
  // not done its work: its run fails and says why, where any other exit code
  // stays a result the next step reads.
  if (caller.workflowStep && input.gitAccess !== undefined && exitCode !== 0) {
    // Only a step that may push has work to lose to a failed connection.
    const refused =
      gitRefusal(stdout, stderr) ??
      ("branches" in input.gitAccess ? gitFailure(stderr) : null);
    if (refused !== null) throw new AppMethodRefusal("forbidden", refused);
  }
  return {
    // Nothing but its time limit cancels a command an App waits for.
    ...(reply.output.status === "cancelled" && {
      message:
        input.timeoutMs < appComputerExecutionBudget.maximumTimeMs
          ? `The command was stopped after ${String(input.timeoutMs / 1_000)} seconds. Give it a longer timeoutMs, up to ${String(appComputerExecutionBudget.maximumTimeMs)}.`
          : longCommandMessage(caller.kind),
    }),
    stdout,
    stderr,
    exitCode,
    stdoutTruncated:
      truncated !== false &&
      truncated.some((stream) => stream.stream === "stdout"),
    stderrTruncated:
      truncated !== false &&
      truncated.some((stream) => stream.stream === "stderr"),
  };
}

/** Agent and Workflow callers keep their pinned, plain refusal contract. */
export async function runShedCommand(
  input: ShedRunCommandInput,
  computer: ExecComputer,
  caller: CommandCaller,
): Promise<ShedRunCommandResult> {
  return runCommandResultSchema.parse(
    await shedExec(input, computer, caller, false),
  );
}

/** Same execution and output handling, with named refusals for the light shell. */
export async function runShedLightCommand(
  input: ShedRunCommandInput,
  computer: ExecComputer,
  caller: CommandCaller,
): Promise<z.output<typeof lightCommandResultSchema>> {
  return lightCommandResultSchema.parse(
    await shedExec(input, computer, caller, true),
  );
}

function claimKey(actor: HostActor, method: Mode, key: string) {
  return JSON.stringify([actor, method, key]);
}
const quote = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;
// A command that ran to completion is a normal result at any exit code,
// zero or not: the caller (a Workflow step, for example) tells "the command
// failed" from "the platform failed" only if a non-zero exit comes back as
// a value, never as a thrown dispatch failure. Only a genuinely missing
// exit status -- the Computer's own record of this process was replaced or
// expired before it observed the exit -- is a platform-level failure to
// report completion at all, and stays an exception.
function completion(exitCode: number | null, logPath: string) {
  if (exitCode === null)
    throw new Error(`Process exit status is unavailable. Log: ${logPath}`);
  return { exitCode, logPath };
}

/** The Computer owns execution and exit state; Shed only remembers the call-to-process link. */
export function createShedRuns(sql: ShedSql) {
  // Unscoped records are not current claims; do not read or import the old ledger.
  // The superseded claim table held credential-lease columns. Preview data is
  // disposable, so it is dropped, never read, copied or migrated.
  sql.exec("DROP TABLE IF EXISTS shed_process_claims");
  sql.exec(
    "CREATE TABLE IF NOT EXISTS shed_native_process_claims (requestKey TEXT PRIMARY KEY, computerId TEXT NOT NULL, command TEXT NOT NULL, cwd TEXT, processId TEXT, phase TEXT NOT NULL, startedAt INTEGER, exitCode INTEGER, logPath TEXT NOT NULL, gitAccess TEXT, port INTEGER, parentId TEXT, stoppedAt INTEGER)",
  );
  // Rows written before ports and restarts were recorded keep their data: the
  // columns are added in place, never reset, and stay null on those rows.
  const columns = new Set(
    z
      .array(z.object({ name: z.string() }))
      .parse(
        sql.exec("PRAGMA table_info(shed_native_process_claims)").toArray(),
      )
      .map((column) => column.name),
  );
  if (!columns.has("port"))
    sql.exec("ALTER TABLE shed_native_process_claims ADD COLUMN port INTEGER");
  if (!columns.has("parentId"))
    sql.exec("ALTER TABLE shed_native_process_claims ADD COLUMN parentId TEXT");
  if (!columns.has("stoppedAt"))
    sql.exec(
      "ALTER TABLE shed_native_process_claims ADD COLUMN stoppedAt INTEGER",
    );
  sql.exec(
    "CREATE TABLE IF NOT EXISTS shed_retired_claim_keys (requestKey TEXT PRIMARY KEY)",
  );
  sql.exec(
    "DELETE FROM shed_native_process_claims WHERE requestKey IN (SELECT requestKey FROM shed_retired_claim_keys)",
  );
  // SQLite appends rowid to each index, breaking claim ties and ordering
  // retired keys across Computers for the same actor and method.
  sql.exec(
    "CREATE INDEX IF NOT EXISTS shed_claim_scope ON shed_native_process_claims (computerId, json_extract(requestKey,'$[0]'), json_extract(requestKey,'$[1]'), startedAt, processId)",
  );
  sql.exec(
    "CREATE INDEX IF NOT EXISTS shed_retired_scope ON shed_retired_claim_keys (json_extract(requestKey,'$[0]'), json_extract(requestKey,'$[1]'))",
  );
  const starting = new Map<string, number | null>();
  function retired(requestKey: string) {
    return (
      sql
        .exec(
          "SELECT requestKey FROM shed_retired_claim_keys WHERE requestKey=?",
          requestKey,
        )
        .toArray().length !== 0
    );
  }
  function scopeRows(actor: HostActor, mode: Mode, computerId: string) {
    return z
      .array(rowSchema)
      .parse(
        sql
          .exec(
            "SELECT * FROM shed_native_process_claims WHERE computerId=? AND json_extract(requestKey,'$[0]')=? AND json_extract(requestKey,'$[1]')=? ORDER BY startedAt ASC, processId ASC, rowid ASC",
            computerId,
            JSON.stringify(actor),
            mode,
          )
          .toArray(),
      );
  }
  function retire(requestKey: string, actor: HostActor, mode: Mode) {
    // Record rejection first, so an interruption cannot turn a retired key into a new start.
    sql.exec(
      "INSERT OR IGNORE INTO shed_retired_claim_keys (requestKey) VALUES (?)",
      requestKey,
    );
    sql.exec(
      "DELETE FROM shed_native_process_claims WHERE requestKey=?",
      requestKey,
    );
    // Replay refusal covers the latest 64 retired calls per member/method.
    // Older opaque keys are outside the retained replay horizon, like native history.
    sql.exec(
      "DELETE FROM shed_retired_claim_keys WHERE rowid IN (SELECT rowid FROM shed_retired_claim_keys WHERE json_extract(requestKey,'$[0]')=? AND json_extract(requestKey,'$[1]')=? ORDER BY rowid DESC LIMIT -1 OFFSET ?)",
      JSON.stringify(actor),
      mode,
      maximumProcessRecords,
    );
  }
  function trimScope(
    actor: HostActor,
    mode: Mode,
    computerId: string,
    current: string,
  ) {
    const rows = scopeRows(actor, mode, computerId);
    let remaining = rows.length;
    for (const row of rows) {
      if (remaining <= maximumProcessRecords) break;
      if (
        row.requestKey === current ||
        row.phase === "running" ||
        starting.has(row.requestKey)
      )
        continue;
      retire(row.requestKey, actor, mode);
      remaining--;
    }
  }
  async function refreshScope(
    actor: HostActor,
    mode: Mode,
    computerId: string,
    computer: ShedComputer,
  ) {
    const rows = scopeRows(actor, mode, computerId);
    if (rows.length < maximumProcessRecords) return null;
    const reply = await computerCall(() => computer.processes({}));
    const refused = shedComputerRefusalSchema.safeParse(reply);
    if (refused.success) return refused.data;
    const inventory = processListOutputSchema.parse(reply);
    for (const row of rows) {
      if (row.processId === null || starting.has(row.requestKey)) continue;
      const process = inventory.processes.find(
        (item) => item.id === row.processId,
      );
      if (process) observe(row.requestKey, process, row.logPath);
    }
    return null;
  }
  function read(requestKey: string) {
    if (retired(requestKey)) return null;
    const row = sql
      .exec(
        "SELECT * FROM shed_native_process_claims WHERE requestKey=?",
        requestKey,
      )
      .toArray()[0];
    return row === undefined ? null : rowSchema.parse(row);
  }
  function observe(
    requestKey: string,
    process: ComputerProcess,
    logPath: string,
  ) {
    sql.exec(
      "UPDATE shed_native_process_claims SET processId=?,phase=?,exitCode=?,startedAt=? WHERE requestKey=?",
      process.id,
      process.state === "exited" ? "exited" : "running",
      process.exitCode,
      process.startedAt,
      requestKey,
    );
    return process.port === null
      ? { process, logPath }
      : { process, logPath, port: process.port };
  }
  function verify(
    prior: z.output<typeof rowSchema>,
    input: ShedRunInput,
    computerId: string,
    parentId: string | null,
  ) {
    if (
      prior.computerId !== computerId ||
      prior.command !== input.command ||
      prior.cwd !== (input.cwd ?? null) ||
      prior.parentId !== parentId ||
      prior.gitAccess !==
        (input.gitAccess === undefined ? null : JSON.stringify(input.gitAccess))
    )
      throw new AppMethodRefusal(
        "conflict",
        "This run was already started with a different command, folder or Computer. Start a new run.",
      );
  }
  async function claim(
    input: ShedStartInput,
    computerId: string,
    rawKey: string,
    actor: HostActor,
    computer: ShedComputer,
    mode: Mode,
    parentId: string | null = null,
    nativeRequestId?: string,
  ) {
    if (actor.kind === "agent")
      return shedComputerRefusalSchema.parse({ error: "not_granted" });
    const requestKey = claimKey(actor, mode, rawKey);
    if (retired(requestKey))
      return shedComputerRefusalSchema.parse({ error: "not_found" });
    const unavailable = await refreshScope(actor, mode, computerId, computer);
    if (unavailable !== null) return unavailable;
    if (retired(requestKey))
      return shedComputerRefusalSchema.parse({ error: "not_found" });
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(requestKey),
    );
    const directory = `/workspace/.fungi/runs/call-${Hex.encode(new Uint8Array(digest))}`;
    function prepare() {
      const logPath = `${directory}/out.log`;
      const script = `mkdir -p ${quote(directory)} && bash -c ${quote(input.command)} 2>&1 | tee ${quote(logPath)}`;
      const processInput: z.input<typeof processInputSchema> = {
        command: `bash -o pipefail -c ${quote(script)}`,
      };
      if (input.cwd !== undefined) processInput.cwd = input.cwd;
      if (input.port !== undefined) processInput.port = input.port;
      // The host's own key reaches the binding first; the caller's request id
      // goes along only when the host attested none, as for an external key.
      const start: z.output<typeof processInputSchema> & {
        requestId?: string;
      } = processInputSchema.parse(processInput);
      if (nativeRequestId !== undefined) start.requestId = nativeRequestId;
      return { start, logPath };
    }
    async function dispatch(
      start: z.output<typeof processInputSchema> & { requestId?: string },
      logPath: string,
    ) {
      starting.set(requestKey, input.port ?? null);
      try {
        const reply = await computerCall(() => computer.processStart(start));
        const refused = shedComputerRefusalSchema.safeParse(reply);
        if (refused.success) {
          sql.exec(
            "DELETE FROM shed_native_process_claims WHERE requestKey=?",
            requestKey,
          );
          return refused.data;
        }
        const process = computerProcessSchema.parse(reply);
        if (process.port !== (input.port ?? null))
          throw new Error(
            "This run was already started with a different port. Start a new run.",
          );
        return observe(requestKey, process, logPath);
      } finally {
        starting.delete(requestKey);
        trimScope(actor, mode, computerId, requestKey);
      }
    }
    const gitAccess =
      input.gitAccess === undefined ? null : JSON.stringify(input.gitAccess);
    async function resume(prior: z.output<typeof rowSchema>) {
      verify(prior, input, computerId, parentId);
      if (prior.phase === "starting") {
        const activePort = starting.get(requestKey);
        if (activePort !== undefined) {
          if (activePort !== (input.port ?? null))
            throw new AppMethodRefusal(
              "conflict",
              "This run was already started with a different port. Start a new run.",
            );
          return pending(5000);
        }
        // The host binding retains this call's native idempotency key across retries.
        if (mode !== "run") {
          const prepared = prepare();
          return dispatch(prepared.start, prior.logPath);
        }
        throw new Error(
          `Process start outcome is unavailable. Log: ${prior.logPath}`,
        );
      }
      const { processes } = processListOutputSchema.parse(
        await computer.processes({}),
      );
      const process = processes.find((item) => item.id === prior.processId);
      if (!process)
        throw new Error(
          `Process is no longer in the Computer inventory. Log: ${prior.logPath}`,
        );
      if (process.port !== (input.port ?? null))
        throw new AppMethodRefusal(
          "conflict",
          "This run was already started with a different port. Start a new run.",
        );
      return observe(requestKey, process, prior.logPath);
    }
    const prior = read(requestKey);
    if (prior) return resume(prior);
    const { start, logPath } = prepare();
    sql.exec(
      "INSERT INTO shed_native_process_claims (requestKey,computerId,command,cwd,phase,logPath,gitAccess,port,parentId) VALUES (?,?,?,?,'starting',?,?,?,?)",
      requestKey,
      computerId,
      input.command,
      input.cwd ?? null,
      logPath,
      gitAccess,
      input.port ?? 0,
      parentId,
    );
    return dispatch(start, logPath);
  }
  function recordOf(row: z.output<typeof rowSchema>): ShedProcessRecord {
    return {
      parentId: row.parentId,
      stoppedAt: row.stoppedAt,
      logPath: row.logPath,
    };
  }
  /** The caller's own latest record of one process; agents never own one. */
  function ownedRow(processId: string, computerId: string, actor: HostActor) {
    if (actor.kind === "agent") return null;
    const row = sql
      .exec(
        "SELECT * FROM shed_native_process_claims WHERE processId=? AND computerId=? AND json_extract(requestKey,'$[0]')=? ORDER BY rowid DESC LIMIT 1",
        processId,
        computerId,
        JSON.stringify(actor),
      )
      .toArray()[0];
    return row === undefined ? null : rowSchema.parse(row);
  }
  /** Notes that the Computer accepted a stop signal for this caller's process. */
  function recordStop(processId: string, computerId: string, actor: HostActor) {
    const row = ownedRow(processId, computerId, actor);
    if (row === null) return;
    sql.exec(
      "UPDATE shed_native_process_claims SET stoppedAt=COALESCE(stoppedAt,?) WHERE requestKey=?",
      Date.now(),
      row.requestKey,
    );
  }
  return {
    owns(processId: string, computerId: string, actor: HostActor) {
      return ownedRow(processId, computerId, actor) !== null;
    },
    /** The processes this caller started on the Computer, by process id. */
    ownedRecords(
      computerId: string,
      actor: HostActor,
    ): ReadonlyMap<string, ShedProcessRecord> {
      if (actor.kind === "agent") return new Map();
      return new Map(
        z
          .array(rowSchema)
          .parse(
            sql
              .exec(
                "SELECT * FROM shed_native_process_claims WHERE processId IS NOT NULL AND computerId=? AND json_extract(requestKey,'$[0]')=? ORDER BY rowid ASC",
                computerId,
                JSON.stringify(actor),
              )
              .toArray(),
          )
          .flatMap((row) =>
            row.processId === null ? [] : [[row.processId, recordOf(row)]],
          ),
      );
    },
    /** What Shed recorded of a process this caller started, or null. */
    recordById(
      processId: string,
      computerId: string,
      actor: HostActor,
    ): ShedProcessRecord | null {
      const row = ownedRow(processId, computerId, actor);
      return row === null ? null : recordOf(row);
    },
    /** The command of a process this caller started, or null. */
    commandById(
      processId: string,
      computerId: string,
      actor: HostActor,
    ): string | null {
      return ownedRow(processId, computerId, actor)?.command ?? null;
    },
    recordStop,
    /** A log named by the process this caller started, not by the call key. */
    logPathById(
      processId: string,
      computerId: string,
      actor: HostActor,
    ): { path: string } | { error: "not_found" } {
      const row = ownedRow(processId, computerId, actor);
      return row === null ? { error: "not_found" } : { path: row.logPath };
    },
    logPath(
      rawKey: string,
      computerId: string,
      actor: HostActor,
    ): { path: string } | { error: "not_found" | "ambiguous" } {
      const rows = [
        read(claimKey(actor, "start", rawKey)),
        read(claimKey(actor, "run", rawKey)),
      ].filter((row) => row !== null && row.processId !== null);
      if (rows.length > 1) return { error: "ambiguous" };
      const row = rows[0];
      return row?.computerId === computerId
        ? { path: row.logPath }
        : { error: "not_found" };
    },
    start(
      input: ShedStartInput,
      computerId: string,
      requestKey: string,
      actor: HostActor,
      computer: ShedComputer,
      nativeRequestId?: string,
    ) {
      return claim(
        input,
        computerId,
        requestKey,
        actor,
        computer,
        "start",
        null,
        nativeRequestId,
      );
    },
    /**
     * Stop one of this caller's processes and start its recorded command, cwd
     * and port as a new process linked by `parentId`. The request id replays
     * the new process; the replaced one is signalled only before that claim.
     */
    async restart(
      processId: z.output<typeof processIdInputSchema>["id"],
      computerId: string,
      requestKey: string,
      actor: HostActor,
      computer: ShedRestartComputer,
      nativeRequestId?: string,
    ) {
      if (actor.kind === "agent")
        return shedComputerRefusalSchema.parse({ error: "not_granted" });
      const parent = ownedRow(processId, computerId, actor);
      if (parent === null || retired(claimKey(actor, "restart", requestKey)))
        return shedComputerRefusalSchema.parse({ error: "not_found" });
      // No recorded port (an older row) or a Git scope cannot be replayed faithfully.
      if (parent.port === null || parent.gitAccess !== null)
        return shedComputerRefusalSchema.parse({ error: "invalid" });
      if (read(claimKey(actor, "restart", requestKey)) === null) {
        const inventory = await computerCall(() => computer.processes({}));
        const refused = shedComputerRefusalSchema.safeParse(inventory);
        if (refused.success) return refused.data;
        const current = processListOutputSchema
          .parse(inventory)
          .processes.find((item) => item.id === processId);
        if (current?.state === "uncertain")
          return shedComputerRefusalSchema.parse({ error: "unavailable" });
        if (current?.state === "running") {
          const reply = await computerCall(() =>
            computer.processKill({ id: processId }),
          );
          const denied = shedComputerRefusalSchema.safeParse(reply);
          if (denied.success) return denied.data;
          // The new process may need the old one's port: wait for its exit.
          const stopped = processKillOutputSchema.parse(reply);
          if (stopped.signalled) recordStop(processId, computerId, actor);
          if (stopped.process.state !== "exited")
            return stopped.signalled
              ? pending(1000)
              : shedComputerRefusalSchema.parse({ error: "unavailable" });
        }
      }
      const input: ShedStartInput = { command: parent.command };
      if (parent.cwd !== null) input.cwd = parent.cwd;
      if (parent.port !== 0) input.port = parent.port;
      const result = await claim(
        input,
        computerId,
        requestKey,
        actor,
        computer,
        "restart",
        processId,
        nativeRequestId,
      );
      return "process" in result ? { ...result, parentId: processId } : result;
    },
    async run(
      input: ShedRunInput,
      computerId: string,
      requestKey: string,
      actor: HostActor,
      computer: ShedComputer,
      nativeRequestId?: string,
    ) {
      if (actor.kind === "agent")
        return shedComputerRefusalSchema.parse({ error: "not_granted" });
      if (retired(claimKey(actor, "run", requestKey)))
        return shedComputerRefusalSchema.parse({ error: "not_found" });
      const prior = read(claimKey(actor, "run", requestKey));
      if (prior) {
        verify(prior, input, computerId, null);
        if (prior.phase === "exited")
          return completion(prior.exitCode, prior.logPath);
      }
      const result = await claim(
        input,
        computerId,
        requestKey,
        actor,
        computer,
        "run",
        null,
        nativeRequestId,
      );
      if ("kind" in result) return result;
      if ("error" in result) return result;
      return result.process.state === "exited"
        ? completion(result.process.exitCode, result.logPath)
        : pending(5000);
    },
  };
}
export type ShedRuns = ReturnType<typeof createShedRuns>;
