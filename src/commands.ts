import type { WhistleCommand } from "@fungi.computer/whistle";

/** Shed's palette commands; the Release declares exactly these. */
export function shedCommands(
  refreshPorts: () => Promise<void>,
  refreshProcesses: () => Promise<void>,
): readonly WhistleCommand<never>[] {
  return [
    {
      id: "refresh-processes",
      title: "Refresh processes",
      category: "Computer",
      description: "Refresh the running processes on this Computer.",
      projections: { palette: {} },
      handler: refreshProcesses,
    },
    {
      id: "refresh-ports",
      title: "Refresh forwarded ports",
      category: "Computer",
      description: "Refresh the forwarded ports on this Computer.",
      projections: { palette: {} },
      handler: refreshPorts,
    },
  ];
}
