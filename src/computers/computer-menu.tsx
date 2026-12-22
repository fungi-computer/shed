import {
  Dialog,
  DialogContent,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "@fungi.computer/caps/components/dialog";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@fungi.computer/caps/components/dropdown-menu";
import { Button } from "@fungi.computer/caps/components/button";
import { HoldButton } from "@fungi.computer/caps/components/hold-button";
import { toast } from "@fungi.computer/caps/components/toaster";
import { cn } from "@fungi.computer/caps/lib/cn";
import { MoreHorizontal, X } from "lucide-react";
import { useState } from "react";
import { reportCatchFailure } from "../failure.js";

/**
 * Actions for a Computer in an inventory row. Each item
 * appears only when its host can do it, so the menu never offers an action
 * that would refuse.
 */
export type ComputerMenuActions = Readonly<{
  /** Size, capacity and where it runs, shown by Details. */
  details?: readonly { label: string; value: string }[] | undefined;
  onStartAgain?: (() => void) | undefined;
  onOpen?: (() => void) | undefined;
  onStop?: (() => void) | undefined;
  keepAwake?:
    Readonly<{ on: boolean; onChange: (on: boolean) => void }> | undefined;
  internet?:
    Readonly<{ on: boolean; onChange: (on: boolean) => void }> | undefined;
  onDelete?: (() => Promise<void>) | undefined;
}>;

export function ComputerMenu({
  computerId,
  name,
  actions,
  className,
}: {
  computerId: string;
  name: string;
  actions: ComputerMenuActions;
  className?: string;
}) {
  const [showingDetails, setShowingDetails] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const {
    details,
    onOpen,
    onStop,
    onStartAgain,
    keepAwake,
    internet,
    onDelete,
  } = actions;
  const switches = keepAwake !== undefined || internet !== undefined;
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={`More for ${name}`}
          className={cn(
            "btn-ghost btn-xs btn-circle caps-icon-button",
            className,
          )}
        >
          <MoreHorizontal aria-hidden="true" className="size-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent className="min-w-48">
          {details ? (
            <DropdownMenuItem
              onSelect={() => {
                setShowingDetails(true);
              }}
            >
              Details
            </DropdownMenuItem>
          ) : null}
          {onOpen ? (
            <DropdownMenuItem onSelect={onOpen}>Open</DropdownMenuItem>
          ) : null}
          <DropdownMenuItem
            onSelect={() => {
              void navigator.clipboard.writeText(computerId).then(
                () => {
                  toast.success("Copied the Computer id", {
                    id: "computer-id-copied",
                  });
                },
                (cause: unknown) => {
                  reportCatchFailure("Could not copy the id", cause);
                },
              );
            }}
          >
            Copy id
          </DropdownMenuItem>
          {onStartAgain ? (
            <DropdownMenuItem onSelect={onStartAgain}>
              Start again
            </DropdownMenuItem>
          ) : null}
          {onStop ? (
            <DropdownMenuItem onSelect={onStop}>Stop</DropdownMenuItem>
          ) : null}
          {switches ? <DropdownMenuSeparator /> : null}
          {keepAwake ? (
            <DropdownMenuCheckboxItem
              checked={keepAwake.on}
              onCheckedChange={keepAwake.onChange}
            >
              Keep awake
            </DropdownMenuCheckboxItem>
          ) : null}
          {internet ? (
            <DropdownMenuCheckboxItem
              checked={internet.on}
              onCheckedChange={internet.onChange}
            >
              Internet access
            </DropdownMenuCheckboxItem>
          ) : null}
          {onDelete ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                onSelect={() => {
                  setConfirmingDelete(true);
                }}
              >
                Delete…
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      {details ? (
        <ComputerDetails
          name={name}
          facts={details}
          open={showingDetails}
          onOpenChange={setShowingDetails}
        />
      ) : null}
      {onDelete ? (
        <Dialog open={confirmingDelete} onOpenChange={setConfirmingDelete}>
          <DialogContent className="grid max-w-md gap-lg">
            <DialogTitle>Delete {name}?</DialogTitle>
            <DialogDescription>
              Its files and processes go with it. This cannot be undone.
            </DialogDescription>
            <DialogFooter>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setConfirmingDelete(false);
                }}
              >
                Cancel
              </Button>
              <HoldButton
                size="sm"
                variant="destructive"
                loading={deleting}
                holdHint="Press and hold to delete."
                onConfirm={() => {
                  setDeleting(true);
                  onDelete().then(
                    () => {
                      setDeleting(false);
                      setConfirmingDelete(false);
                    },
                    (cause: unknown) => {
                      setDeleting(false);
                      reportCatchFailure(`Could not delete ${name}`, cause);
                    },
                  );
                }}
              >
                Delete {name}
              </HoldButton>
            </DialogFooter>
            <p className="m-0 text-right text-[11px] text-(--stipe-fg-muted)">
              Press and hold to delete.
            </p>
          </DialogContent>
        </Dialog>
      ) : null}
    </>
  );
}

/** The same Computer facts dialog, opened from a collection row or host chrome. */
export function ComputerDetails({
  name,
  facts,
  open,
  onOpenChange,
}: {
  name: string;
  facts: readonly { label: string; value: string }[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="grid max-w-sm gap-md">
        <div className="flex items-center justify-between gap-sm">
          <DialogTitle>{name}</DialogTitle>
          <DialogClose aria-label="Close details" className="btn-sm btn-circle">
            <X className="size-4" />
          </DialogClose>
        </div>
        <DialogDescription>Size, capacity and where it runs.</DialogDescription>
        <dl className="m-0 grid text-sm" data-computer-facts>
          {facts.map(({ label, value }) => (
            <div
              key={label}
              className="grid min-h-8 grid-cols-[6rem_minmax(0,1fr)] items-center gap-md"
            >
              <dt className="text-(--stipe-fg-muted)">{label}</dt>
              <dd className="m-0 font-mono text-xs">{value}</dd>
            </div>
          ))}
        </dl>
      </DialogContent>
    </Dialog>
  );
}
