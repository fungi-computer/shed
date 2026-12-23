import {
  computerFleetCreate,
  createFleetComputer,
  readComputerCreditNeed,
  readComputerSizeOffers,
} from "@fungi.computer/agar/computer";
import type { AppRoot } from "@fungi.computer/agar";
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
import { reportCatchFailure } from "../failure.js";
import { useReportFailureOnce } from "../use-failure-once.js";
import type { NewComputerSize } from "./new-computer-dialog.js";

/** What Shed needs to offer New Computer: the host's sizes and a create call. */
export type ComputerCreate = Readonly<{
  sizes: readonly NewComputerSize[];
  run: (input: ComputerCreateInput) => Promise<ComputerCreateOutcome>;
  /** Why the Team cannot pay for one, when the host knows it cannot. */
  credit: ComputerCredit | null;
}>;

/** A Team that cannot pay, and the way to the host's own Billing. */
export type ComputerCredit = Readonly<{ message: string; add: () => void }>;

/**
 * The host's New Computer, or null when this member may not create Computers
 * (the host registers `computer.fleet.create` only for members it admits), so
 * Shed shows no control at all.
 */
export function useComputerCreate(
  app: (QueryApp & Pick<AppRoot, "ui">) | null,
): ComputerCreate | null {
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
  const credit = useQuery({
    ...capabilityQuery(
      app,
      computerFleetCreate,
      queryKeys.of(app, "fleet-credit"),
      () => {
        if (!app) throw new Error("No App connection");
        return readComputerCreditNeed(app.capabilities);
      },
    ),
    enabled: allowed,
    // Credit can be added elsewhere: read again when the member comes back.
    refetchOnWindowFocus: "always",
  });
  useReportFailureOnce(
    "fleet-credit",
    "Could not check the Team's credit",
    credit,
    null,
  );
  if (!allowed || !offers.data) return null;
  const addCredit = async () => {
    try {
      // Resolves when the host's Billing closes.
      await app.ui.openTeamBilling();
      await credit.refetch();
    } catch (cause) {
      reportCatchFailure("Billing could not be opened", cause);
    }
  };
  return {
    sizes: offers.data.map((offer) => ({
      id: offer.id,
      ...computerSizeCatalog[offer.id],
      hourlyUsd: offer.hourlyUsd,
    })),
    run: (input) => createFleetComputer(app.capabilities, input),
    credit: credit.data
      ? {
          message: credit.data.message,
          add: () => {
            void addCredit();
          },
        }
      : null,
  };
}
