import { AppError, type CapabilityDirectory } from "@fungi.computer/agar";
import { appMethods } from "@fungi.computer/agar/backend";
import { bareNavigationCommand } from "./shell-route.js";
import { ComputerDeclined } from "../failure.js";
import {
  runCommandInputSchema,
  runCommandResultSchema,
} from "./run-command-contract.js";
import { maximumCommandCharacters } from "@fungi.computer/computer-contract";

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
 * Run one light-routed command through the Shed App's own `runCommand`
 * method — the same host-mediated Computer exec path every other Shed
 * caller (processes, workflow git pass) already uses on both Hub and
 * standalone Oyster.
 */
export async function runLightCommand(
  capabilities: CapabilityDirectory,
  input: LightRunInput,
  signal: AbortSignal,
): Promise<LightRunResult> {
  // The exec primitive has no state event yet (slice S1 of the light shell
  // proposal): each light run is its own process, so a bare `cd`/`export`
  // would otherwise report success and persist nothing. Refuse it honestly
  // instead of faking a result.
  const bare = bareNavigationCommand(input.command);
  if (bare)
    return {
      stdout: "",
      stderr: `light: ${bare.name} does not persist here yet; run \`full ${input.command}\` instead.\n`,
      exitCode: 1,
      cwd: input.cwd,
      env: input.env,
    };
  if (!capabilities.has(appMethods))
    throw new AppError("Computer execution is not available", {
      code: "CAPABILITY_DENIED",
      retryable: false,
    });
  const request = runCommandInputSchema.parse({
    command: lightScript(input.command),
    cwd: input.cwd,
  });
  const raw = await capabilities
    .require(appMethods)
    .call("runCommand", JSON.stringify(request));
  signal.throwIfAborted();
  const result = runCommandResultSchema.parse(raw);
  if ("error" in result && result.error === "output_unavailable")
    throw new AppError("The command produced no result", {
      code: "DISCONNECTED",
      retryable: true,
    });
  if ("error" in result) throw new ComputerDeclined(result);
  return {
    stdout: result.stdout,
    stderr:
      result.message === undefined
        ? result.stderr
        : `${result.stderr}light: the command ran too long and was stopped; run \`full ${input.command}\` for longer work.\n`,
    exitCode: result.exitCode,
    cwd: input.cwd,
    env: input.env,
  };
}
