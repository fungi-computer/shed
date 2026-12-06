import {
  Dialog,
  DialogContent,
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
import { MoreHorizontal } from "lucide-react";
import { useState } from "react";
import { reportCatchFailure } from "../failure.js";

/**
 * Everything about a Computer that is not its one header button. Each item
 * appears only when its host can do it, so the menu never offers an action
 * that would refuse.
 */
export type ComputerMenuActions = Readonly<{
  onFiles?: (() => void) | undefined;
  onUsage?: (() => void) | undefined;
  onOpen?: (() => void) | undefined;
  onNewComputer?: (() => void) | undefined;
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
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const {
    onOpen,
    onFiles,
    onUsage,
    onNewComputer,
    onStop,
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
          {onFiles ? (
            <DropdownMenuItem onSelect={onFiles}>Files</DropdownMenuItem>
          ) : null}
          {onUsage ? (
            <DropdownMenuItem onSelect={onUsage}>Usage</DropdownMenuItem>
          ) : null}
          {onOpen ? (
            <DropdownMenuItem onSelect={onOpen}>Open</DropdownMenuItem>
          ) : null}
          {onNewComputer ? (
            <DropdownMenuItem onSelect={onNewComputer}>
              New Computer
            </DropdownMenuItem>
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
      {onDelete ? (
        <Dialog open={confirmingDelete} onOpenChange={setConfirmingDelete}>
          <DialogContent className="grid max-w-md gap-lg">
            <DialogTitle>Delete {name}?</DialogTitle>
            <DialogDescription>
              Its files and processes go with it. This cannot be undone.
            </DialogDescription>
            <DialogFooter>
              <Button
                variant="ghost"
                onClick={() => {
                  setConfirmingDelete(false);
                }}
              >
                Cancel
              </Button>
              <HoldButton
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
          </DialogContent>
        </Dialog>
      ) : null}
    </>
  );
}
