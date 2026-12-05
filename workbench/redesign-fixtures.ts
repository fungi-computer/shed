import type {
  ComputerSizeOffer,
  ComputerSummary,
} from "../src/computers/computer-model.js";

/**
 * The Shed redesign's shared review data (SPEC §2.3), with the review's
 * number decisions settled:
 * - a row's process count is its running processes (field-notes runs 2 of
 *   the 5 it remembers);
 * - "4 of 25 running" counts Computers holding a slot: 3 running and the
 *   starting pr-1182-review, the same 4 the Running filter shows;
 * - today's costs add up to the $0.82 in the header.
 * Visual review only; no Computer is contacted.
 */

export const sizes = {
  small: {
    id: "small",
    label: "Small",
    vcpus: 2,
    memoryGib: 4,
    hourlyUsd: 0.015,
  },
  default: {
    id: "default",
    label: "Default",
    vcpus: 4,
    memoryGib: 8,
    hourlyUsd: 0.03,
  },
  large: {
    id: "large",
    label: "Large",
    vcpus: 8,
    memoryGib: 16,
    hourlyUsd: 0.06,
  },
} as const satisfies Record<ComputerSizeOffer["id"], ComputerSizeOffer>;

/** The Team plan's running Computers at once. */
export const runningLimit = 25;

const minutes = (value: number) => value * 60;
const hours = (h: number, m: number) => h * 3600 + m * 60;

export const computers: readonly ComputerSummary[] = [
  {
    id: "cmp_7k2q9f",
    name: "field-notes",
    size: sizes.default,
    runtime: { state: "running" },
    stateSeconds: hours(2, 14),
    keepAwake: false,
    runningProcesses: 2,
    costTodayUsd: 0.07,
  },
  {
    id: "cmp_3hx81a",
    name: "api-staging",
    size: sizes.large,
    runtime: { state: "running" },
    stateSeconds: hours(9, 40),
    keepAwake: true,
    runningProcesses: 1,
    costTodayUsd: 0.58,
  },
  {
    id: "cmp_m0d4ce",
    name: "home",
    size: sizes.default,
    runtime: { state: "running" },
    stateSeconds: hours(5, 2),
    keepAwake: false,
    runningProcesses: 0,
    costTodayUsd: 0.15,
  },
  {
    id: "cmp_pr1182",
    name: "pr-1182-review",
    size: sizes.small,
    runtime: { state: "starting" },
    stateSeconds: 12,
    keepAwake: false,
    runningProcesses: 0,
    costTodayUsd: 0,
  },
  {
    id: "cmp_scr9nt",
    name: "scraper-nightly",
    size: sizes.small,
    runtime: { state: "sleeping" },
    stateSeconds: minutes(38),
    keepAwake: false,
    runningProcesses: 0,
    costTodayUsd: 0.02,
  },
  {
    id: "cmp_docs22",
    name: "docs-site",
    size: sizes.default,
    runtime: { state: "queued", position: 2 },
    stateSeconds: null,
    keepAwake: false,
    runningProcesses: 0,
    costTodayUsd: 0,
  },
  {
    id: "cmp_mlev01",
    name: "ml-eval",
    size: sizes.large,
    runtime: { state: "start_failed" },
    stateSeconds: null,
    keepAwake: false,
    runningProcesses: 0,
    costTodayUsd: 0,
  },
];
