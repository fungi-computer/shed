import { computerFleetCreate } from "@fungi.computer/agar/computer";
import type { AppRoot } from "@fungi.computer/agar";
import { EmptyState } from "@fungi.computer/caps/blocks/empty-state";
import { BookOpen, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { NewComputerDialog } from "./new-computer-dialog.js";
import type { ComputerCreate } from "./use-computer-create.js";

export const openComputersGuide = () => {
  globalThis.open(
    "https://docs.fungi.computer/concepts/computer/",
    "_blank",
    "noopener",
  );
};

/**
 * Shed without a Computer. One main action makes one (or, for a Team with no
 * credit, adds credit first); a member who may not create one reads who can.
 */
export function NoComputerState({
  app,
  create,
  onAllowAccess,
  description = "Shed runs a terminal, processes and previews on one of your Team's Computers.",
  absence,
}: {
  app: Pick<AppRoot, "capabilities"> | null;
  /** The host's New Computer, when this member may create one. */
  create: ComputerCreate | null;
  description?: string;
  absence: "team-computers-empty" | "computer-context";
  onAllowAccess?: (() => void) | undefined;
}) {
  const [creating, setCreating] = useState(false);
  const mayNotCreate =
    app !== null && !app.capabilities.has(computerFleetCreate);
  const credit = create?.credit ?? null;
  const primary = credit
    ? {
        label: "Add credit",
        onSelect: credit.add,
      }
    : create
      ? {
          label: "New Computer",
          onSelect: () => {
            setCreating(true);
          },
        }
      : null;
  return (
    <main className="flex h-full min-h-0 flex-col bg-base-100 text-base-content">
      <EmptyState
        data-absence={absence}
        variant="list"
        title="No Computer in this window"
        description={
          credit?.message ??
          (mayNotCreate
            ? `${description} You can't create one here: ask your Team's owner.`
            : description)
        }
        {...(primary ? { primaryAction: primary } : {})}
        actionList={[
          ...(onAllowAccess
            ? [
                {
                  label: "Allow Computer access",
                  icon: <ShieldCheck />,
                  onSelect: onAllowAccess,
                },
              ]
            : []),
          {
            label: "How Computers work",
            icon: <BookOpen />,
            meta: "docs",
            onSelect: openComputersGuide,
          },
        ]}
      />
      {create ? (
        <NewComputerDialog
          open={creating}
          onOpenChange={setCreating}
          sizes={create.sizes}
          credit={create.credit}
          onCreate={create.run}
        />
      ) : null}
    </main>
  );
}
