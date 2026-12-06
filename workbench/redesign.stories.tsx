import { Workbench } from "./shed.stories.js";
import type { StoryDefault } from "@ladle/react";
import type { ComputerCreateOutcome } from "@fungi.computer/agar/computer-contracts";
import { Button } from "@fungi.computer/caps/components/button";
import { Toaster } from "@fungi.computer/caps/components/toaster";
import { useState } from "react";
import { ComputerFacts } from "../src/computers/computer-facts.js";
import { ComputerRail } from "../src/computers/computer-rail.js";
import {
  stateDetail,
  summaryFacts,
  type ComputerSummary,
} from "../src/computers/computer-model.js";
import { ComputerState } from "../src/computers/computer-state.js";
import { ComputersList } from "../src/computers/computers-list.js";
import { NewComputerDialog } from "../src/computers/new-computer-dialog.js";
import { computers, runningLimit, sizes } from "./redesign-fixtures.js";

export default { title: "Shed / Computers" } satisfies StoryDefault;

/** Every runtime state as a dot and its word, with one facts line each. */
export const StateAndFacts = () => (
  <main className="min-h-dvh bg-base-100 p-xl font-sans text-sm text-base-content">
    <ul className="m-0 grid max-w-3xl list-none gap-lg p-0">
      {computers.map((computer) => (
        <li key={computer.id} className="grid gap-2xs">
          <span className="flex items-baseline gap-md">
            <span className="font-semibold">{computer.name}</span>
            <ComputerState
              runtime={computer.runtime}
              detail={stateDetail(computer)}
            />
          </span>
          <ComputerFacts facts={summaryFacts(computer)} />
        </li>
      ))}
    </ul>
  </main>
);

function Fleet({ initial }: { initial: readonly ComputerSummary[] }) {
  const [fleet, setFleet] = useState(initial);
  const [creating, setCreating] = useState(false);
  const update = (id: string, change: Partial<ComputerSummary>) => {
    setFleet((current) =>
      current.map((computer) =>
        computer.id === id ? { ...computer, ...change } : computer,
      ),
    );
  };
  return (
    <div className="h-dvh">
      <Toaster position="bottom-right" />
      <ComputersList
        computers={fleet}
        runningLimit={runningLimit}
        fromHourlyUsd={sizes.small.hourlyUsd}
        guideHref="https://docs.fungi.computer/concepts/computer/"
        onOpen={() => undefined}
        onCreate={() => {
          setCreating(true);
        }}
        onStartAgain={(id) => {
          update(id, { runtime: { state: "starting" }, stateSeconds: 0 });
        }}
        menuActions={(computer) => ({
          onStop:
            computer.runtime.state === "running"
              ? () => {
                  update(computer.id, {
                    runtime: { state: "sleeping" },
                    stateSeconds: 0,
                  });
                }
              : undefined,
          keepAwake: {
            on: computer.keepAwake,
            onChange: (on) => {
              update(computer.id, { keepAwake: on });
            },
          },
          onDelete: () => {
            setFleet((current) =>
              current.filter((item) => item.id !== computer.id),
            );
            return Promise.resolve();
          },
        })}
      />
      <NewComputerDialog
        open={creating}
        onOpenChange={setCreating}
        sizes={Object.values(sizes)}
        onCreate={() =>
          Promise.resolve({
            kind: "created" as const,
            computer: {
              computerId: "cmp_new",
              name: "field-notes-2",
              size: "default" as const,
            },
          })
        }
      />
    </div>
  );
}

/** The Team's Computers, filtered by the rail; one coral action. */
export const List = () => <Fleet initial={computers} />;

/** The first run: the rail at zero and one invitation. */
export const ListEmpty = () => <Fleet initial={[]} />;

function Dialog({ result }: { result: ComputerCreateOutcome }) {
  const [open, setOpen] = useState(true);
  return (
    <div className="grid h-dvh place-items-center bg-base-100">
      <Toaster position="bottom-right" />
      <Button
        onClick={() => {
          setOpen(true);
        }}
      >
        New Computer
      </Button>
      <NewComputerDialog
        open={open}
        onOpenChange={setOpen}
        sizes={Object.values(sizes)}
        onCreate={() => Promise.resolve(result)}
      />
    </div>
  );
}

/** Name, size and internet; the price said once per size. */
export const NewComputer = () => (
  <Dialog
    result={{
      kind: "created",
      computer: {
        computerId: "cmp_new",
        name: "field-notes-2",
        size: "default",
      },
    }}
  />
);

/** A Team without credit: Create refuses and one toast names the cause. */
export const NewComputerRefused = () => (
  <Dialog
    result={{
      kind: "refused",
      cause: "funding_required",
      message: "Add credit to this Team in Billing to create Computers.",
    }}
  />
);

/** Same built page and live terminal fixture as every tab capture; rail is fixture-only. */
export const ComputerWithRail = () => {
  const [selected, setSelected] = useState("cmp_7k2q9f");
  const computer =
    computers.find((item) => item.id === selected) ?? computers[0];
  return (
    <div className="flex h-dvh">
      <nav
        aria-label="Computers"
        className="hidden w-[200px] shrink-0 overflow-auto bg-base-200 px-sm py-lg min-[672px]:block"
      >
        <ComputerRail
          computers={computers}
          selectedId={computer.id}
          onSelect={setSelected}
        />
      </nav>
      <div className="min-w-0 flex-1">
        <Workbench
          key={computer.id}
          runtime={computer.runtime}
          name={computer.name}
        />
      </div>
    </div>
  );
};
