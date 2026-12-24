import * as z from "zod";
import {
  appComputerExecutionBudget,
  computerExecutionRequestSchema,
  computerOperationResultSchema,
  execOutputSchema,
  maximumStreamBytes,
  pathSchema,
} from "@fungi.computer/computer-contract";

/** Backend-mediated refusal of a Computer operation. Shared by every Shed App
 * method that can be declined instead of run. */
const computerRefusalSchema = z.strictObject({
  error: z.enum([
    "not_granted",
    "revoked",
    "grantor_lost_authority",
    "unavailable",
    "invalid",
    "invalid_path",
    "too_large",
    "conflict",
    "not_found",
  ]),
});
const budgetRefusalSchema = z.strictObject({
  error: z.literal("attachment_budget_exceeded"),
  kind: z.enum(["exec", "write"]),
  retryAfterMs: z.number().int().min(1).max(86400000),
});
const timeoutRefusalSchema = z.strictObject({
  error: z.literal("timeout"),
  requestId: computerOperationResultSchema.shape.requestId,
});
export const shedComputerRefusalSchema = z.union([
  computerRefusalSchema,
  budgetRefusalSchema,
  timeoutRefusalSchema,
]);

const workspacePath = pathSchema.refine(
  (value) => !value.split("/").includes(".."),
  "Parent path segments are not allowed",
);

/**
 * Wire contract for the Shed `runCommand` App method: one host-mediated
 * Computer exec, used today by the light shell prompt (routed-light
 * commands) through `app.methods`. The method's own replay identity and
 * backend selection stay host-owned, so the model/page input omits them.
 */
export const runCommandInputSchema = computerExecutionRequestSchema(
  appComputerExecutionBudget,
)
  .omit({ requestId: true, backend: true })
  .extend({ cwd: workspacePath.optional() });

// A byte slice ending inside UTF-8 can decode to a replacement character,
// adding at most two encoded bytes to each native bounded stream.
const maximumDecodedStreamBytes = maximumStreamBytes + 2;
const runCommandOutputSchema = execOutputSchema
  .pick({ stdout: true, stderr: true, exitCode: true })
  .extend({
    stdout: z.string().max(maximumDecodedStreamBytes),
    stderr: z.string().max(maximumDecodedStreamBytes),
    stdoutTruncated: z.boolean(),
    stderrTruncated: z.boolean(),
    /** Set when the command was stopped at its time limit: what to do instead. */
    message: z.string().optional(),
  })
  .refine(
    (value) =>
      new TextEncoder().encode(value.stdout).byteLength <=
        maximumDecodedStreamBytes &&
      new TextEncoder().encode(value.stderr).byteLength <=
        maximumDecodedStreamBytes,
    "Command stream exceeds the native Computer output bound",
  );

export const runCommandResultSchema = z.union([
  runCommandOutputSchema,
  computerRefusalSchema,
  budgetRefusalSchema,
  timeoutRefusalSchema
    .pick({ error: true })
    .extend({ message: z.string().optional() }),
  // Only a Workflow step gets this; others read the reason in stderr.
  z.strictObject({
    error: z.literal("output_unavailable"),
  }),
]);

/** A refusal `runCommand` returned instead of running the command. */
export type RunCommandRefusal = Extract<
  z.output<typeof runCommandResultSchema>,
  { error: string }
>;
