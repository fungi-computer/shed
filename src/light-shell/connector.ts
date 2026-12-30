import { AppError, type CapabilityDirectory } from "@fungi.computer/agar";
import { appMethods } from "@fungi.computer/agar/backend";
import { ComputerDeclined } from "../failure.js";
import {
  runCommandInputSchema,
  lightCommandResultSchema,
} from "./run-command-contract.js";
import {
  appComputerExecutionBudget,
  maximumCommandCharacters,
} from "@fungi.computer/computer-contract";

export type LightRunInput = Readonly<{
  command: string;
  cwd: string;
  env: Readonly<Record<string, string>>;
}>;
export type LightRunResult = Readonly<{
  stdout: string;
  stderr: string;
  exitCode: number;
  cwd: string;
  env: Readonly<Record<string, string>>;
}>;

// `runCommand` has no env field and is an agent tool that must not change, and
// the exec has no TTY. This prefix asks colour-aware tools for colour. GNU
// `ls`/`grep` and `rg` stay plain without their own flags; none are injected.
const colourPrefix =
  "export FORCE_COLOR=1 CLICOLOR_FORCE=1 COLORTERM=truecolor TERM=xterm-256color; ";

/** The script to exec: coloured when the prefix still fits the command bound. */
function lightScript(command: string): string {
  return colourPrefix.length + command.length <= maximumCommandCharacters
    ? `${colourPrefix}${command}`
    : command;
}

/**
 * Run one light-routed command through the Shed App's hidden `runLightCommand`
 * method — the same host-mediated Computer exec path every other Shed
 * caller (processes, workflow git pass) already uses on both Hub and
 * standalone Oyster.
 */
export async function runLightCommand(
  capabilities: CapabilityDirectory,
  input: LightRunInput,
  signal: AbortSignal,
): Promise<LightRunResult> {
  if (!capabilities.has(appMethods))
    throw new AppError("Computer execution is not available", {
      code: "CAPABILITY_DENIED",
      retryable: false,
    });
  const request = runCommandInputSchema.parse({
    command: lightScript(input.command),
    cwd: input.cwd,
    // The longest one call may wait. Without it the command gets ten seconds.
    timeoutMs: appComputerExecutionBudget.maximumTimeMs,
  });
  const raw = await capabilities
    .require(appMethods)
    .call("runLightCommand", JSON.stringify(request));
  signal.throwIfAborted();
  const result = lightCommandResultSchema.parse(raw);
  if ("error" in result && result.error === "output_unavailable")
    throw new AppError("The command produced no result", {
      code: "DISCONNECTED",
      retryable: true,
    });
  const limit = `${String(appComputerExecutionBudget.maximumTimeMs / 1_000)} seconds`;
  const runInFull = `Run \`full ${input.command}\` to let it run until it ends.`;
  if ("error" in result && result.error === "timeout")
    return {
      stdout: "",
      stderr: `light: no answer in ${limit}, the longest a light command can take; it may still be running. ${runInFull}\n`,
      exitCode: -1,
      cwd: input.cwd,
      env: input.env,
    };
  if ("error" in result) throw new ComputerDeclined(result);
  return {
    stdout: result.stdout,
    stderr:
      result.message === undefined
        ? result.stderr
        : `${result.stderr}light: stopped after ${limit}, the longest a light command can run. ${runInFull}\n`,
    exitCode: result.exitCode,
    cwd: input.cwd,
    env: input.env,
  };
}
