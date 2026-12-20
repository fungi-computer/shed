import type { AppError } from "@fungi.computer/agar";
import type {
  ComputerInstrumentSnapshot,
  ComputerUsage,
  ComputerProcess,
  ComputerProcessLogs,
  ComputerRefusal,
  ComputerPorts,
  ComputerPortsResult,
} from "@fungi.computer/agar/computer";
import type { ComputerStateKind } from "./failure.js";
import { createContext, useContext } from "react";
import type {
  PortAction,
  PortChangeResult,
  ComputerPortsStatus,
} from "./shed-ports.js";
import type { ComputerCreate } from "./computers/use-computer-create.js";
import type { UseQueryOptions } from "@tanstack/react-query";
import type { ProcessAction } from "./shed-processes.js";

export type ShedProcessCommand = {
  command: string;
  cwd?: string;
  port?: number;
};

export type ShedData = {
  /** The selected Computer's instrument, where the host reports one. */
  computer?: {
    snapshot: ComputerInstrumentSnapshot | null;
    usageAvailable?: boolean;
    /** Tell the host the Usage tab is open, so Billing is read faster. */
    watchUsage?: (open: boolean) => void;
    usage?: ComputerUsage | null;
    usageLoading?: boolean;
    usageFailed?: boolean;
    retryUsage?: () => void;
    stop?: { run: () => void; pending: boolean } | null;
    start: { run: () => void; pending: boolean } | null;
    /** New Computer, present only where the host admits this member to create. */
    create?: ComputerCreate | null;
    setInternet: ((enabled: boolean) => void) | null;
  };
  ports: {
    items: ComputerPorts["ports"] | null;
    status: ComputerPortsStatus;
    setup?: Extract<ComputerPortsResult, { error: string }>["setup"];
    /** Why the ports cannot be listed, in plain words, when listing failed. */
    failure?: { message: string; state: ComputerStateKind | null } | null;
    actions?: ReadonlyMap<number, PortAction>;
    refresh?: () => void | Promise<void>;
    expose?: (port: number) => PortChangeResult | Promise<PortChangeResult>;
    unexpose?: (port: number) => PortChangeResult | Promise<PortChangeResult>;
  };
  processes: {
    items: readonly ComputerProcess[] | null;
    loading: boolean;
    /** Why the inventory cannot be read, in plain words, or null when it can. */
    error: (ComputerRefusal & { state: ComputerStateKind | null }) | null;
    /** The one action that fixes `error`, when this window can offer it. */
    fix?: () => void | Promise<void>;
    actions?: ReadonlyMap<string, ProcessAction>;
    refresh?: () => void | Promise<void>;
    /** Read the inventory again and say whether every command's state is known. */
    check?: () => Promise<"confirmed" | "unknown" | "failed">;
    stop?: (id: string) => void | Promise<void>;
    start?: (input: ShedProcessCommand) => boolean | Promise<boolean>;
    unavailableReason?: string | undefined;
    output?:
      | {
          processId: string | null;
          query(id: string): UseQueryOptions<ComputerProcessLogs, AppError>;
          data: ComputerProcessLogs | null;
          loading: boolean;
          failed: boolean;
          retry(): void | Promise<void>;
          select(id: string | null): void;
        }
      | undefined;
  };
};

/** The workspace owns Query; the Computer page consumes its readouts. */
export const ShedDataContext = createContext<ShedData | null>(null);

export function useShedData(): ShedData {
  const data = useContext(ShedDataContext);
  if (!data) throw new Error("Shed data requires a workspace provider");
  return data;
}
