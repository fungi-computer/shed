import { Option, Schema } from "effect";
import * as Redacted from "effect/Redacted";
import { toast } from "@fungi.computer/caps/components/toaster";
import { typedFailureMessage } from "@fungi.computer/agar/errors";
import { describeComputerRefusal } from "@fungi.computer/agar/computer";
import { computerUnreachableMessage } from "@fungi.computer/agar/computer-contracts";
import { startLeadIn } from "./sentence.js";
import type { LightCommandRefusal } from "./light-shell/run-command-contract.js";

/** A Computer refusal carried to the surface that names it. */
export class ComputerDeclined extends Error {
  readonly refusal: LightCommandRefusal;
  constructor(refusal: LightCommandRefusal) {
    super(describeComputerRefusal(refusal).message);
    this.name = "ComputerDeclined";
    this.refusal = refusal;
  }
}

/**
 * The one sentence a failure toast shows: what failed, then the decoded cause
 * (a Computer refusal, or an App error's stated cause). Any other rejection
 * may carry private host text, so it takes the generic line; exception text
 * never reaches the toast.
 */
export function failureMessage(what: string, cause: unknown): string {
  if (cause instanceof ComputerDeclined) return `${what}: ${cause.message}`;
  return typedFailureMessage(what, cause);
}

const hostFailureSchema = Schema.Struct({
  name: Schema.Literal("AppError"),
  code: Schema.Literal("HOST_FAILURE"),
  retryable: Schema.Boolean,
  reason: Schema.optional(Schema.String),
});

// The cause a Computer stated for refusing (did not start, starting, queued,
// full): its own sentence is what the person reads.
const computerRefusedSchema = Schema.Struct({
  name: Schema.Literal("AppError"),
  reason: Schema.Literal("computer_refused"),
  retryable: Schema.Boolean,
  detail: Schema.String,
});

const accessFailureSchema = Schema.Struct({
  name: Schema.Literal("AppError"),
  code: Schema.Literals(["CAPABILITY_DENIED", "CAPABILITY_REVOKED"]),
});

const pendingDeliverySchema = Schema.Struct({
  name: Schema.Literal("AppError"),
  code: Schema.Literal("DELIVERY_PENDING"),
});

const terminalTimeoutSchema = Schema.Struct({
  reason: Schema.Literals(["shell_silent", "terminal_connection_timeout"]),
  name: Schema.Literal("AppError"),
  code: Schema.Literal("TIMEOUT"),
  retryable: Schema.Literal(true),
});

/** The terminal host bounded its connection or guest readiness wait. */
export function isTerminalTimeout(cause: unknown): boolean {
  return Schema.is(terminalTimeoutSchema)(cause);
}

/** What the shared notice says while a permission change is still being delivered. */
const accessPendingMessage =
  "Your access is still being set up. Shed connects when it is ready.";

/**
 * A permission change the Hub has accepted but not yet delivered: the window
 * is not allowed or refused, only not ready. Asking again shortly is right.
 */
export function isComputerAccessPending(cause: unknown): boolean {
  return Option.isSome(
    Schema.decodeUnknownOption(pendingDeliverySchema)(cause),
  );
}

/** What a failure says about the Computer, when it says anything. */
export type ComputerStateKind = "unreachable" | "waiting" | "stated" | "denied";

type ComputerState = Readonly<{
  /** The sentence the one notice shows. */
  text: string;
  /**
   * What the state is, so the notice picks its tone from this and never from
   * its words: the Computer did not answer, is on its way (news, not an
   * error), stated a final cause, or this window may not use it.
   */
  kind: ComputerStateKind;
  /** Retry the read whose cause this notice shows. */
  retry?: () => void;
}>;

/** What every surface says when this window's Computer access is gone or missing. */
const computerAccessMessage = "This App needs permission to use this Computer.";

/**
 * The Computer's state as a failure states it: a retryable host failure with
 * no stated cause is a Computer that did not answer; a Computer refusal that
 * states its own sentence (starting, queued, did not start, full) says that;
 * a denied or
 * revoked capability is a missing permission. A failure with a closed `reason`
 * is an App failure and is worded by that reason instead.
 */
function computerState(cause: unknown): ComputerState | null {
  if (isComputerDenied(cause))
    return { text: computerAccessMessage, kind: "denied" };
  if (isComputerAccessPending(cause))
    return { text: accessPendingMessage, kind: "waiting" };
  const refused = Schema.decodeUnknownOption(computerRefusedSchema)(cause);
  if (Option.isSome(refused) && refused.value.detail.trim() !== "")
    return {
      text: refused.value.detail,
      kind: refused.value.retryable ? "waiting" : "stated",
    };
  return isComputerUnreachable(cause)
    ? {
        text: `${computerUnreachableMessage} Shed keeps trying.`,
        kind: "unreachable",
      }
    : null;
}

const lostConnectionSchema = Schema.Struct({
  name: Schema.Literal("AppError"),
  code: Schema.Literal("DISCONNECTED"),
  retryable: Schema.Literal(true),
});

/** The host lost its connection to the Computer and will not retry by itself. */
export function isConnectionLost(cause: unknown): boolean {
  return Schema.is(lostConnectionSchema)(cause);
}

/** This window's access to the Computer is missing or was revoked. */
export function isComputerDenied(cause: unknown): boolean {
  return Option.isSome(Schema.decodeUnknownOption(accessFailureSchema)(cause));
}

/**
 * True when the host (or the Computer behind it) did not answer and said no
 * more: a retryable host failure with no stated cause. Trying again later is
 * the right answer, so the terminal retries by itself.
 */
export function isComputerUnreachable(cause: unknown): boolean {
  const decoded = Schema.decodeUnknownOption(hostFailureSchema)(cause);
  return (
    Option.isSome(decoded) &&
    decoded.value.retryable &&
    decoded.value.reason === undefined
  );
}

// Surfaces that already say a failure in place (the terminal panel, the
// Processes note), so the same failure is not also a toast.
const onScreen = new Set<string>();
// What each caller currently says about the Computer.
const computerStates = new Map<string, ComputerState>();
let shownState: ComputerState | null = null;
let shownComputerToastId: string | number | undefined;
let syncQueued = false;

/**
 * Decide the shared notice after the current commit's effects have all run:
 * a surface and a poll can change in the same render, and the notice follows
 * their final state rather than the order their effects ran in.
 */
function syncComputerNotice(): void {
  if (syncQueued) return;
  syncQueued = true;
  queueMicrotask(() => {
    syncQueued = false;
    applyComputerNotice();
  });
}

function applyComputerNotice(): void {
  const open = !onScreen.has("terminal");
  const wanted = open
    ? ([...computerStates].filter(([key]) => !onScreen.has(key)).at(-1)?.[1] ??
      null)
    : null;
  if (wanted === null) {
    if (shownState !== null && shownComputerToastId !== undefined)
      toast.dismiss(shownComputerToastId);
    // A recovered notice can still be exiting. Let Sonner give the next
    // failure a fresh identity so the old exit cannot remove it.
    shownComputerToastId = undefined;
  } else if (
    wanted.text !== shownState?.text ||
    wanted.retry !== shownState.retry
  ) {
    const options: NonNullable<Parameters<typeof toast.error>[1]> = {
      closeButton: true,
    };
    if (shownComputerToastId !== undefined) options.id = shownComputerToastId;
    const retry = wanted.retry;
    if (retry !== undefined)
      options.action = {
        label: "Retry",
        onClick: () => {
          // Sonner removes an action's toast after the click. A failed
          // Retry needs a fresh id while that toast is still exiting.
          shownComputerToastId = undefined;
          retry();
        },
      };
    // A Computer that is on its way (starting, queued) is news, not an error.
    shownComputerToastId =
      wanted.kind === "waiting"
        ? toast.info(wanted.text, options)
        : toast.error(wanted.text, options);
  }
  shownState = wanted;
}

const onScreenListeners = new Set<() => void>();

/** A surface says it shows (or no longer shows) its failure in place. */
export function setFailureOnScreen(key: string, shown: boolean): void {
  if (onScreen.has(key) === shown) return;
  if (shown) onScreen.add(key);
  else onScreen.delete(key);
  syncComputerNotice();
  for (const listener of onScreenListeners) listener();
}

let generation = 0;

/** Bumps when `forgetComputerStates` runs, so polled reads begin new streaks. */
export function computerStateGeneration(): number {
  return generation;
}

/**
 * The window's capabilities were replaced (access granted): what each read
 * said about the Computer is out of date. Forget it all, and let every read
 * that still fails report afresh.
 */
export function forgetComputerStates(): void {
  computerStates.clear();
  generation += 1;
  syncComputerNotice();
  for (const listener of onScreenListeners) listener();
}

/** Whether `key`'s surface says its failure in place right now. */
export function failureOnScreen(key: string): boolean {
  return onScreen.has(key);
}

export function subscribeFailureOnScreen(listener: () => void): () => void {
  onScreenListeners.add(listener);
  return () => {
    onScreenListeners.delete(listener);
  };
}

/** What a failure says about the Computer, so surfaces that say it too stay quiet. */
export function computerStateKind(cause: unknown): ComputerStateKind | null {
  return computerState(cause)?.kind ?? null;
}

/** A call for `key` reached the Computer again; its share of the notice ends. */
export function clearComputerUnreachable(key: string): void {
  computerStates.delete(key);
  syncComputerNotice();
}

/**
 * Report a failure as one toast. A Computer that did not answer shares one
 * notice across every call (`key` names the caller); a surface that shows its
 * failure in place passes its key to {@link setFailureOnScreen} and gets none.
 * A read may supply its Retry action; shared notices keep the action paired
 * with the same caller whose cause they show.
 */
export function reportCatchFailure(
  message: string,
  cause: unknown,
  key: string = message,
  retry?: () => void,
): void {
  reportCaughtError(cause);
  const state = computerState(cause);
  if (state !== null) {
    if (retry === undefined) computerStates.set(key, state);
    else computerStates.set(key, { ...state, retry });
    syncComputerNotice();
    return;
  }
  if (onScreen.has(key)) return;
  const shown = failureMessage(message, cause);
  toast.error(shown, {
    // An action removes its toast. Never reuse that exiting toast's id for
    // a failed Retry; the read owner already deduplicates background failures.
    ...(retry ? { action: { label: "Retry", onClick: retry } } : { id: shown }),
    closeButton: true,
  });
}

/**
 * Answer a press the Computer refused, such as Stop: its own toast every time.
 * The shared notice says a standing state once and stays quiet under the
 * terminal's card; a person who pressed again must still be told why nothing
 * happened.
 */
export function reportRefusedPress(what: string, cause: unknown): void {
  reportCaughtError(cause);
  const state = computerState(cause);
  let shown = failureMessage(what, cause);
  if (state?.kind === "unreachable")
    shown = `${what}: ${computerUnreachableMessage}`;
  else if (state !== null) shown = `${what}: ${state.text}`;
  toast.error(shown, { closeButton: true });
}

/**
 * One phrase naming why a failure happened, with no title and no final
 * period, for a surface that already shows what failed. Redacts like
 * {@link failureMessage}: only a decoded cause is worded.
 */
export function failureReason(cause: unknown): string {
  if (cause instanceof ComputerDeclined)
    return cause.message.replace(/\.$/u, "");
  const state = computerState(cause);
  if (state !== null) return state.text.replace(/\.$/u, "");
  return failureMessage("", cause).replace(/^: /u, "").replace(/\.$/u, "");
}

/**
 * Why a Wake or Start did not start the Computer, as the plain clause the
 * page says in place of "asleep": the Computer's stated cause without its
 * "Your Computer didn't start:" lead-in, which the page's own title says.
 */
export function startFailureReason(cause: unknown): string {
  const stated = failureReason(cause);
  const reason = stated.replace(startLeadIn, "");
  return reason === "" ? stated : reason;
}

const loggedAppErrorSchema = Schema.Struct({
  name: Schema.Literal("AppError"),
  code: Schema.String,
  retryable: Schema.optional(Schema.Boolean),
  reason: Schema.optional(Schema.String),
  detail: Schema.optional(Schema.String),
});

/**
 * Log a caught failure for diagnosis. An App error's name, code, stated
 * reason and the cause the Computer gave (`detail`) print; any other rejection may carry
 * private host text and logs redacted.
 */
export function reportCaughtError(cause: unknown): void {
  const typed = Schema.decodeUnknownOption(loggedAppErrorSchema)(cause);
  if (Option.isSome(typed) && typed.value.code === "DISCONNECTED") return;
  if (cause instanceof DOMException && cause.name === "AbortError") return;
  console.error(
    "Shed operation failed",
    Option.isSome(typed)
      ? {
          name: typed.value.name,
          code: typed.value.code,
          retryable: typed.value.retryable,
          reason: typed.value.reason,
          detail: typed.value.detail,
        }
      : Redacted.make(cause),
  );
}
