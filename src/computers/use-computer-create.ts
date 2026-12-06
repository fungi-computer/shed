import {
  computerFleetCreate,
  createFleetComputer,
  readComputerSizeOffers,
} from "@fungi.computer/agar/computer";
import {
  computerSizeCatalog,
  type ComputerCreateInput,
  type ComputerCreateOutcome,
} from "@fungi.computer/agar/computer-contracts";
import {
  capabilityQuery,
  queryKeys,
  type QueryApp,
} from "@fungi.computer/agar/query";
import { useQuery } from "@tanstack/react-query";
import type { NewComputerSize } from "./new-computer-dialog.js";

/** What Shed needs to offer New Computer: the host's sizes and a create call. */
export type ComputerCreate = Readonly<{
  sizes: readonly NewComputerSize[];
  run: (input: ComputerCreateInput) => Promise<ComputerCreateOutcome>;
}>;

/**
 * The host's New Computer, or null when this member may not create Computers
 * (the host registers `computer.fleet.create` only for members it admits), so
 * Shed shows no control at all.
 */
export function useComputerCreate(app: QueryApp | null): ComputerCreate | null {
  const allowed = app?.capabilities.has(computerFleetCreate) === true;
  const offers = useQuery({
    ...capabilityQuery(
      app,
      computerFleetCreate,
      queryKeys.of(app, "fleet-offers"),
      () => {
        if (!app) throw new Error("No App connection");
        return readComputerSizeOffers(app.capabilities);
      },
    ),
    enabled: allowed,
    staleTime: 5 * 60_000,
  });
  if (!allowed || !offers.data) return null;
  return {
    sizes: offers.data.map((offer) => ({
      id: offer.id,
      ...computerSizeCatalog[offer.id],
      hourlyUsd: offer.hourlyUsd,
    })),
    run: (input) => createFleetComputer(app.capabilities, input),
  };
}
