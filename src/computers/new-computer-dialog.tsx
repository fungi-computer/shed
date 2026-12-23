import {
  computerCreateInputSchema,
  type ComputerCreateInput,
  type ComputerCreateOutcome,
} from "@fungi.computer/agar/computer-contracts";
import { defineIdFamily } from "@fungi.computer/cairn/id";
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
import { useId, useRef, useState, type FormEvent } from "react";
import { reportCatchFailure } from "../failure.js";
import {
  dailyCostLine,
  formatHourly,
  sizeResources,
  type ComputerSizeOffer,
} from "./computer-model.js";
import type { ComputerCredit } from "./use-computer-create.js";

const requestIds = defineIdFamily({
  family: "shed-computer-create",
  version: 1,
  kinds: { request: { prefix: "request" } },
});

/** One size the host offers: its resources and hourly price, null where unbilled. */
export type NewComputerSize = Readonly<
  Omit<ComputerSizeOffer, "hourlyUsd"> & { hourlyUsd: number | null }
>;

export type NewComputerDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sizes: readonly NewComputerSize[];
  /** Why the Team cannot pay; said in place of Create Computer. */
  credit?: ComputerCredit | null;
  /** The host creates the Computer, or refuses with the cause. */
  onCreate: (input: ComputerCreateInput) => Promise<ComputerCreateOutcome>;
};

/**
 * Name, size and internet; nothing else to decide. Each size shows its price
 * once, and one line says what a whole day awake costs. A refusal (no credit,
 * a Team limit, a taken name) is one toast naming the cause; the form stays.
 */
export function NewComputerDialog({
  open,
  onOpenChange,
  sizes,
  credit = null,
  onCreate,
}: NewComputerDialogProps) {
  const nameId = useId();
  const [name, setName] = useState("");
  const [sizeId, setSizeId] = useState<NewComputerSize["id"]>(
    sizes.find((size) => size.id === "default")?.id ??
      sizes.at(0)?.id ??
      "default",
  );
  const [internet, setInternet] = useState(true);
  const [creating, setCreating] = useState(false);
  // State lags a second click in the same tick; the ref does not.
  const sending = useRef(false);
  // A retry of the same choices keeps its identity, so the host creates one.
  const intent = useRef<{ key: string; requestId: string } | null>(null);
  const chosen = sizes.find((size) => size.id === sizeId) ?? sizes.at(0);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (sending.current) return;
    const key = JSON.stringify([name.trim(), sizeId, internet]);
    if (intent.current?.key !== key)
      intent.current = { key, requestId: requestIds.request.generate() };
    const parsed = computerCreateInputSchema.safeParse({
      name,
      size: sizeId,
      internet,
      requestId: intent.current.requestId,
    });
    if (!parsed.success) {
      toast.error(
        parsed.error.issues[0]?.message ?? "Check the name and size.",
        { id: "computer-create-invalid", closeButton: true },
      );
      return;
    }
    const input = parsed.data;
    const label =
      input.name === undefined || input.name === ""
        ? "the Computer"
        : input.name;
    sending.current = true;
    setCreating(true);
    onCreate(input).then(
      (outcome) => {
        sending.current = false;
        setCreating(false);
        if (outcome.kind === "created") {
          intent.current = null;
          onOpenChange(false);
          return;
        }
        const shown = `Could not create ${label}: ${outcome.message}`;
        toast.error(shown, { id: shown, closeButton: true });
      },
      (cause: unknown) => {
        sending.current = false;
        setCreating(false);
        reportCatchFailure(`Could not create ${label}`, cause);
      },
    );
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(520px,calc(100vw-2rem))] max-w-none">
        <form className="grid gap-lg" onSubmit={submit}>
          <DialogTitle>New Computer</DialogTitle>
          {/* Sections part with hairlines; the dialog is the only frame. */}
          <div className="grid">
            <div className="grid gap-xs py-md">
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
                className="input-sm font-mono"
                placeholder="Leave blank to generate a name"
                value={name}
                onChange={(event) => {
                  setName(event.currentTarget.value);
                }}
              />
            </div>
            <div className="grid gap-sm py-md">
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
                className="grid grid-cols-1 gap-xs"
              >
                {sizes.map((size) => (
                  <label
                    key={size.id}
                    data-size={size.id}
                    className={cn(
                      "grid min-h-8 cursor-pointer grid-cols-[auto_minmax(0,1fr)_8rem_5rem] items-center gap-x-sm rounded-field border-l-2 border-transparent px-xs text-sm transition-colors hover:bg-base-200/70",
                      size.id === sizeId && "border-secondary bg-secondary/15",
                    )}
                  >
                    <RadioGroupItem
                      value={size.id}
                      aria-label={size.label}
                      density="compact"
                    />
                    <span className="font-semibold">{size.label}</span>
                    <span className="text-right font-mono text-xs tabular-nums text-(--stipe-fg-muted)">
                      {sizeResources(size)}
                    </span>
                    <span className="text-right font-mono text-xs tabular-nums">
                      {size.hourlyUsd === null
                        ? "Not billed by Fungi"
                        : formatHourly(size.hourlyUsd)}
                    </span>
                  </label>
                ))}
              </RadioGroup>
              {chosen?.hourlyUsd != null ? (
                <p className="m-0 font-mono text-xs text-(--stipe-fg-muted)">
                  {dailyCostLine({ ...chosen, hourlyUsd: chosen.hourlyUsd })}
                </p>
              ) : null}
            </div>
            <label className="mt-md flex min-h-8 items-center gap-sm text-sm">
              <Switch
                checked={internet}
                onCheckedChange={setInternet}
                aria-label="Internet access"
              />
              Internet access
            </label>
          </div>
          {credit ? (
            <p role="status" className="m-0 text-sm">
              {credit.message}
            </p>
          ) : null}
          <DialogFooter className="border-t border-base-300 pt-md">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                onOpenChange(false);
              }}
            >
              Cancel
            </Button>
            {credit ? (
              <Button type="button" size="sm" onClick={credit.add}>
                Add credit
              </Button>
            ) : (
              <Button type="submit" size="sm" loading={creating}>
                Create Computer
              </Button>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
