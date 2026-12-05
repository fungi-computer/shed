import type { ComputerRuntimeState } from "@fungi.computer/agar/computer";
import { Button } from "@fungi.computer/caps/components/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogTitle,
} from "@fungi.computer/caps/components/dialog";
import { Input } from "@fungi.computer/caps/components/input";
import {
  RadioGroup,
  RadioGroupItem,
} from "@fungi.computer/caps/components/radio-group";
import { Switch } from "@fungi.computer/caps/components/switch";
import { toast } from "@fungi.computer/caps/components/toaster";
import { cn } from "@fungi.computer/caps/lib/cn";
import { useId, useState, type FormEvent } from "react";
import { reportCatchFailure } from "../failure.js";
import {
  dailyCostLine,
  formatHourly,
  sizeResources,
  type ComputerSizeOffer,
} from "./computer-model.js";

/** What the person chose; the host creates it and reports where it stands. */
export type NewComputerInput = Readonly<{
  name: string;
  size: ComputerSizeOffer["id"];
  internet: boolean;
}>;

/** A Computer name: lowercase letters, numbers and dashes, starting with one of the first two. */
const computerNamePattern = /^[a-z0-9][a-z0-9-]{0,62}$/;

export type NewComputerDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sizes: readonly ComputerSizeOffer[];
  /** A starting name, such as the next free one. */
  defaultName?: string | undefined;
  running: number;
  runningLimit: number;
  onCreate: (input: NewComputerInput) => Promise<ComputerRuntimeState>;
  /** Show the running Computers, offered when a new one has to queue. */
  onViewRunning?: (() => void) | undefined;
};

/**
 * Name, size and internet; nothing else to decide. Each size shows its price
 * once, and one line says what a whole day awake costs. A start that has to
 * wait for a free slot is queued, not refused, and says so in a toast.
 */
export function NewComputerDialog({
  open,
  onOpenChange,
  sizes,
  defaultName = "",
  running,
  runningLimit,
  onCreate,
  onViewRunning,
}: NewComputerDialogProps) {
  const nameId = useId();
  const [name, setName] = useState(defaultName);
  const [sizeId, setSizeId] = useState<ComputerSizeOffer["id"]>(
    sizes.find((size) => size.id === "default")?.id ??
      sizes.at(0)?.id ??
      "default",
  );
  const [internet, setInternet] = useState(true);
  const [creating, setCreating] = useState(false);
  const chosen = sizes.find((size) => size.id === sizeId) ?? sizes.at(0);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!computerNamePattern.test(trimmed)) {
      toast.error("Use lowercase letters, numbers and dashes for the name.", {
        id: "computer-name-invalid",
        closeButton: true,
      });
      return;
    }
    setCreating(true);
    onCreate({ name: trimmed, size: sizeId, internet }).then(
      (runtime) => {
        setCreating(false);
        onOpenChange(false);
        if (runtime.state !== "queued") return;
        const title = `${trimmed} is queued · position ${String(runtime.position)}`;
        const description = `Your Team has ${String(running)} of ${String(runningLimit)} running. It starts when a slot frees up.`;
        const id = `computer-queued-${trimmed}`;
        if (onViewRunning)
          toast.info(title, {
            id,
            closeButton: true,
            description,
            action: { label: "View running", onClick: onViewRunning },
          });
        else toast.info(title, { id, closeButton: true, description });
      },
      (cause: unknown) => {
        setCreating(false);
        reportCatchFailure(`Could not create ${trimmed}`, cause);
      },
    );
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(520px,calc(100vw-2rem))] max-w-none">
        <form className="grid gap-lg" onSubmit={submit}>
          <DialogTitle>New Computer</DialogTitle>
          {/* Sections part with hairlines; the dialog is the only frame. */}
          <div className="grid divide-y divide-base-300 border-y border-base-300">
            <div className="grid gap-xs py-lg">
              <label
                htmlFor={nameId}
                className="text-[11px] font-semibold uppercase tracking-wide text-(--stipe-fg-muted)"
              >
                Name
              </label>
              <Input
                id={nameId}
                name="name"
                autoComplete="off"
                spellCheck={false}
                className="font-mono"
                value={name}
                onChange={(event) => {
                  setName(event.currentTarget.value);
                }}
              />
            </div>
            <div className="grid gap-sm py-lg">
              <span
                id={`${nameId}-size`}
                className="text-[11px] font-semibold uppercase tracking-wide text-(--stipe-fg-muted)"
              >
                Size
              </span>
              <RadioGroup
                aria-labelledby={`${nameId}-size`}
                value={sizeId}
                onValueChange={(value) => {
                  const next = sizes.find((size) => size.id === value);
                  if (next) setSizeId(next.id);
                }}
                className="grid grid-cols-1 gap-xs sm:grid-cols-3"
              >
                {sizes.map((size) => (
                  <label
                    key={size.id}
                    data-size={size.id}
                    className={cn(
                      "grid cursor-pointer grid-cols-[auto_1fr] items-center content-start gap-x-sm rounded-field border-l-2 border-transparent px-md py-sm transition-colors hover:bg-base-200/70",
                      size.id === sizeId && "border-secondary bg-secondary/15",
                    )}
                  >
                    <RadioGroupItem value={size.id} aria-label={size.label} />
                    <span className="font-semibold">{size.label}</span>
                    <span className="col-start-2 whitespace-nowrap font-mono text-xs text-(--stipe-fg-muted)">
                      {sizeResources(size)}
                    </span>
                    <span className="col-start-2 mt-xs font-mono text-lg">
                      {formatHourly(size.hourlyUsd)}
                    </span>
                  </label>
                ))}
              </RadioGroup>
              {chosen ? (
                <p className="m-0 font-mono text-xs text-(--stipe-fg-muted)">
                  {dailyCostLine(chosen)}
                </p>
              ) : null}
            </div>
            <label className="flex items-center gap-md py-lg text-sm">
              <Switch
                checked={internet}
                onCheckedChange={setInternet}
                aria-label="Internet access"
              />
              Internet access
            </label>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                onOpenChange(false);
              }}
            >
              Cancel
            </Button>
            <Button type="submit" loading={creating}>
              Create Computer
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
