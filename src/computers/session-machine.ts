import {
  failureReason,
  isComputerAccessPending,
  isComputerDenied,
  isComputerUnreachable,
  isConnectionLost,
  isTerminalTimeout,
} from "../failure.js";
import { asSentence } from "../sentence.js";
import { computerUnreachableMessage } from "@fungi.computer/agar/computer-contracts";

/** What the Computer is doing, as far as the terminal needs to know. */
export type TerminalRuntime =
  /** Running, or not known (no details read): connecting is the right move. */
  | Readonly<{ kind: "ready" }>
  | Readonly<{ kind: "starting"; position?: number }>
  | Readonly<{ kind: "stopping" }>
  | { kind: "asleep"; reason?: string; wake?: TerminalRuntimeAction }
  | {
      kind: "start_failed";
      reason?: string;
      startAgain?: TerminalRuntimeAction;
    };

/** A start the Computer's owner may ask for from the terminal. */
export type TerminalRuntimeAction = Readonly<{
  run: () => void;
  pending: boolean;
}>;

/**
 * The one statement a failed terminal makes. The Computer's own state, when
 * known, outranks what the connection attempt saw: a sleeping or failed
 * Computer needs a start, not a retry, and a starting one needs only time.
 */
function failureCopy(input: {
  runtime: TerminalRuntime;
  /** The connect failed because the Computer did not answer. */
  unreachable: boolean;
  /** The connect failure in one plain sentence, for any other cause. */
  cause: string | null;
  /** A permission change is accepted but not yet delivered to this window. */
  pending: boolean;
  /** This window may not use the Computer; the way to ask, when it has one. */
  denied: TerminalRuntimeAction | "unavailable" | null;
  timedOut: boolean;
  /** The host lost the connection; only the person starts another. */
  lost: boolean;
  /** The terminal was open when this failed, so it ended. */
  wasOpen: boolean;
  attempts: number;
  retrying: boolean;
}) {
  const {
    runtime,
    unreachable,
    cause,
    denied,
    pending,
    timedOut,
    lost,
    wasOpen,
    attempts,
    retrying,
  } = input;
  const none = {
    progress: false,
    autoRetry: false,
    action: null,
    manualRetry: false,
  } as const;
  switch (runtime.kind) {
    case "stopping":
      return {
        ...none,
        title: "Computer is stopping",
        description: "The terminal is closed while it stops.",
        progress: true,
      };
    case "starting":
      // A queue's count lives in the header chip; saying it twice would give
      // two numbers for one place in line.
      return {
        ...none,
        title:
          runtime.position === undefined
            ? "Your Computer is starting"
            : "Your Computer is queued",
        description:
          runtime.position === undefined
            ? "The terminal connects when it is up."
            : "It starts when a server has room. The terminal connects when it is up.",
        progress: true,
      };
    case "asleep":
      return {
        ...none,
        title: "Computer is sleeping",
        description:
          runtime.reason === undefined
            ? "It costs nothing while asleep."
            : asSentence(runtime.reason),
        action:
          runtime.wake === undefined
            ? null
            : { ...runtime.wake, label: "Start" },
      };
    case "start_failed":
      return {
        ...none,
        title: "Your Computer didn't start",
        description:
          runtime.reason === undefined
            ? "Start it again. It starts with its saved files."
            : asSentence(runtime.reason),
        action:
          runtime.startAgain === undefined
            ? null
            : { ...runtime.startAgain, label: "Start again" },
      };
    case "ready":
      if (pending)
        return {
          ...none,
          title: "Your access is being set up",
          description: "The terminal connects when it is ready.",
          progress: true,
          autoRetry: true,
        };
      if (denied !== null)
        return {
          ...none,
          title: "This App needs permission",
          description: "Allow access to use this Computer's terminal.",
          action:
            denied === "unavailable"
              ? null
              : { ...denied, label: "Allow access" },
        };
      if (timedOut)
        return {
          ...none,
          title: cause?.replace(/\.$/u, "") ?? "The shell didn't answer",
          description:
            retrying || attempts < 1
              ? "Trying again…"
              : "Retry the connection.",
          autoRetry: attempts < 1,
          manualRetry: true,
        };
      if (lost)
        return {
          ...none,
          title: "Connection lost",
          description: "The connection to this Computer was lost.",
          manualRetry: true,
        };
      return unreachable
        ? {
            ...none,
            title: computerUnreachableMessage.replace(/\.$/u, ""),
            description: "Shed keeps trying and connects when it answers.",
            autoRetry: true,
            manualRetry: true,
          }
        : {
            ...none,
            title: wasOpen
              ? "Terminal disconnected"
              : "Terminal could not connect",
            description:
              cause ??
              "Retry the connection, or open Computer settings to check the runtime.",
            manualRetry: true,
          };
  }
}

export type TerminalState = "starting" | "open" | "failed" | "closed";
/** One Computer and attachment attempt; renderer and transport handles stay outside. */
export type ComputerSession = Readonly<{
  computerId: string;
  runtime: TerminalRuntime;
  phase: TerminalState;
  failure: Readonly<{
    kind:
      | "unreachable"
      | "pending"
      | "denied"
      | "cause"
      | "display"
      | "timeout"
      | "lost";
    description: string;
    wasOpen: boolean;
  }> | null;
  grant: "none" | "asking" | "connecting";
  revision: number;
  attempts: number;
  recovered: number;
}>;

export type ComputerSessionEvent =
  | Readonly<{ type: "computer"; computerId: string; runtime: TerminalRuntime }>
  | Readonly<{ type: "retry"; revision: number; automatic?: boolean }>
  | Readonly<{
      type:
        | "connecting"
        | "opened"
        | "closed"
        | "granted"
        | "grant-started"
        | "grant-finished";
      revision: number;
    }>
  | Readonly<{ type: "failed"; revision: number; cause: unknown }>
  | Readonly<{ type: "display-failed"; computerId: string; cause: unknown }>;

function create(computerId: string, runtime: TerminalRuntime): ComputerSession {
  return {
    computerId,
    runtime,
    phase: runtime.kind === "ready" ? "starting" : "failed",
    failure: null,
    grant: "none",
    revision: 0,
    attempts: 0,
    recovered: 0,
  };
}

function connection(state: ComputerSession): number | null {
  return state.runtime.kind !== "asleep" &&
    (state.phase === "starting" || state.phase === "open")
    ? state.revision
    : null;
}

function failed(
  state: ComputerSession,
  cause: unknown,
  display = false,
): ComputerSession {
  if (
    (!display && state.phase === "closed") ||
    (state.phase === "failed" && state.failure !== null)
  )
    return state;
  return {
    ...state,
    phase: "failed",
    grant: "none",
    failure: {
      kind: display
        ? "display"
        : isTerminalTimeout(cause)
          ? "timeout"
          : isConnectionLost(cause)
            ? "lost"
            : isComputerUnreachable(cause)
              ? "unreachable"
              : isComputerAccessPending(cause)
                ? "pending"
                : isComputerDenied(cause)
                  ? "denied"
                  : "cause",
      description: asSentence(failureReason(cause)),
      wasOpen: state.phase === "open",
    },
  };
}

function transition(
  state: ComputerSession,
  event: ComputerSessionEvent,
): ComputerSession {
  if ("revision" in event && event.revision !== state.revision) return state;
  switch (event.type) {
    case "computer": {
      if (event.computerId !== state.computerId)
        return {
          ...create(event.computerId, event.runtime),
          revision: state.revision + 1,
          recovered: state.recovered,
        };
      const becameReady =
        state.runtime.kind !== "ready" && event.runtime.kind === "ready";
      return {
        ...state,
        runtime: event.runtime,
        phase:
          event.runtime.kind === "asleep"
            ? "failed"
            : becameReady &&
                state.phase !== "open" &&
                state.failure?.kind !== "display"
              ? "starting"
              : state.phase,
        attempts: becameReady ? 0 : state.attempts,
      };
    }
    case "retry":
      if (state.runtime.kind !== "ready") return state;
      if (
        event.automatic &&
        (state.phase !== "failed" ||
          !failureCopy({
            runtime: state.runtime,
            unreachable: state.failure?.kind === "unreachable",
            pending: state.failure?.kind === "pending",
            denied: null,
            cause: null,
            timedOut: state.failure?.kind === "timeout",
            lost: state.failure?.kind === "lost",
            wasOpen: state.failure?.wasOpen === true,
            attempts: state.attempts,
            retrying: false,
          }).autoRetry)
      )
        return state;
      return {
        ...state,
        phase: "starting",
        revision: state.revision + 1,
        // Keep host backoff; a person's Retry gives a timed-out shell a fresh attempt.
        attempts: event.automatic
          ? Math.min(4, state.attempts + 1)
          : state.failure?.kind === "timeout"
            ? 0
            : state.attempts,
      };
    case "connecting":
      return state.phase === "starting"
        ? state
        : { ...state, phase: "starting" };
    case "opened":
      if (state.phase !== "starting" || state.runtime.kind === "asleep")
        return state;
      return {
        ...state,
        phase: "open",
        failure: null,
        grant: "none",
        attempts: 0,
        recovered: state.recovered + (state.failure === null ? 0 : 1),
      };
    case "closed":
      return state.phase === "open" ? { ...state, phase: "closed" } : state;
    case "failed":
      return failed(state, event.cause);
    case "display-failed":
      return event.computerId === state.computerId
        ? failed(state, event.cause, true)
        : state;
    case "grant-started":
      return state.failure?.kind === "denied" && state.grant === "none"
        ? { ...state, grant: "asking" }
        : state;
    case "grant-finished":
      return state.grant === "asking" ? { ...state, grant: "none" } : state;
    case "granted":
      if (state.failure?.kind !== "denied" || state.grant === "connecting")
        return state;
      return {
        ...state,
        grant: "connecting",
        phase: state.runtime.kind === "ready" ? "starting" : "failed",
        revision: state.revision + 1,
        attempts: 0,
      };
  }
}

/** Late callbacks cannot speak for a replacement attempt or selected Computer. */
function step(
  state: ComputerSession,
  event: ComputerSessionEvent,
): ComputerSession {
  const next = transition(state, event);
  return next.revision === state.revision &&
    (connection(next) === null) !== (connection(state) === null)
    ? { ...next, revision: state.revision + 1 }
    : next;
}

/** Rendering, notice ownership and retry timing are one decision, never effects. */
function view(
  state: ComputerSession,
  options: {
    hidden?: boolean;
    covered?: boolean;
    allowAccess?: () => void;
  } = {},
) {
  const denied =
    state.failure?.kind === "denied" && state.grant !== "connecting";
  const retrying =
    state.phase === "starting" &&
    (state.failure?.kind === "unreachable" ||
      state.failure?.kind === "pending" ||
      state.failure?.kind === "timeout");
  const failure = failureCopy({
    runtime: state.runtime,
    unreachable: state.failure?.kind === "unreachable",
    pending: state.failure?.kind === "pending",
    timedOut: state.failure?.kind === "timeout",
    lost: state.failure?.kind === "lost",
    wasOpen: state.failure?.wasOpen === true,
    attempts: state.attempts,
    retrying,
    cause: state.failure?.description ?? null,
    denied: !denied
      ? null
      : options.allowAccess === undefined
        ? "unavailable"
        : { run: options.allowAccess, pending: state.grant === "asking" },
  });
  return {
    phase: state.phase,
    failure,
    retrying,
    retryLabel:
      state.failure?.kind === "timeout"
        ? "Retry"
        : state.failure?.kind === "lost"
          ? "Reconnect"
          : "Try again",
    denied,
    connection: connection(state),
    showMessage: (state.phase === "failed" || retrying) && !options.covered,
    // Admission belongs to the panel before its renderer is ready too: a
    // polled refusal must not toast before the card mounts. Keep ownership
    // through grant delivery even while no card is shown.
    where:
      state.phase === "starting" ||
      state.phase === "failed" ||
      state.grant !== "none"
        ? ("panel" as const)
        : null,
    retryAfterMs:
      state.phase === "failed" && failure.autoRetry && !options.hidden
        ? Math.min(30_000, 2_000 * 2 ** state.attempts)
        : null,
  };
}

export const computerSession = { create, step, view };
