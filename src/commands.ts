import type { WhistleCommand } from "@fungi.computer/whistle";

/** Shed's palette commands; the Release declares these and the terminal one. */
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

export const terminalCommand = {
  id: "toggle-terminal",
  title: "Toggle terminal drawer",
  category: "Computer",
  description: "Show or hide the terminal below the current tab.",
  projections: { bindings: { values: ["ctrl+`", "<leader>t"] }, palette: {} },
};
