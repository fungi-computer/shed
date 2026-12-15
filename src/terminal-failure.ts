import { asSentence } from "./sentence.js";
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

/** What the failed terminal panel says and offers. */
export type TerminalFailureCopy = Readonly<{
  title: string;
  description: string;
  /** Show progress: the Computer is on its way and the terminal follows. */
  progress: boolean;
  /** Shed asks again by itself, so the panel states that. */
  autoRetry: boolean;
  /** A control that gets the Computer running, in place of Retry. */
  action: (TerminalRuntimeAction & Readonly<{ label: string }>) | null;
  /** Retry and Open settings belong to a Computer that should be up. */
  manualRetry: boolean;
}>;

/**
 * The one statement a failed terminal makes. The Computer's own state, when
 * known, outranks what the connection attempt saw: a sleeping or failed
 * Computer needs a start, not a retry, and a starting one needs only time.
 */
export function terminalFailureCopy(input: {
  runtime: TerminalRuntime;
  /** The connect failed because the Computer did not answer. */
  unreachable: boolean;
  /** The connect failure in one plain sentence, for any other cause. */
  cause: string | null;
  /** A permission change is accepted but not yet delivered to this window. */
  pending: boolean;
  /** This window may not use the Computer; the way to ask, when it has one. */
  denied: TerminalRuntimeAction | "unavailable" | null;
}): TerminalFailureCopy {
  const { runtime, unreachable, cause, denied, pending } = input;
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
            : "It starts when a host has room. The terminal connects when it is up.",
        progress: true,
      };
    case "asleep":
      return {
        ...none,
        title: "Computer is stopped",
        description:
          runtime.reason === undefined
            ? "It costs nothing while asleep. Files are saved."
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
            ? "Start it again. Its files are where you left them."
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
            title: "Terminal could not connect",
            description:
              cause ??
              "Retry the connection, or open Computer settings to check the runtime.",
            manualRetry: true,
          };
  }
}
