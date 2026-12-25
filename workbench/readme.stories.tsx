import type { Story, StoryDefault } from "@ladle/react";
import { useState } from "react";
import { TerminalPanel } from "../src/terminal-panel.js";
import { createShedFixture, fernwoodShowcase } from "./fixtures.js";
export default { title: "Shed" } satisfies StoryDefault;
function Terminal() {
  const [fixture] = useState(() =>
    createShedFixture({ showcase: fernwoodShowcase }),
  );
  const [ready, setReady] = useState(false);
  return (
    <div
      className="flex h-dvh flex-col"
      data-readme-terminal={ready ? "ready" : "loading"}
    >
      <TerminalPanel
        app={fixture.app}
        computerId={fernwoodShowcase.computer}
        onStatusChange={(status) => {
          setReady(status.state === "open");
        }}
      />
    </div>
  );
}
export const ReadmeTerminal: Story = () => <Terminal />;
ReadmeTerminal.meta = {
  mockDate: "2026-12-05T09:20:00Z",
  width: 1280,
  readme: {
    height: 800,
    ready: "[data-readme-terminal=ready]",
    files: ["apps/shed/docs/media/terminal.png"],
  },
};
export const ReadmePhone: Story = () => <Terminal />;
ReadmePhone.meta = {
  mockDate: "2026-12-05T09:20:00Z",
  width: 390,
  readme: {
    height: 844,
    ready: "[data-readme-terminal=ready]",
    files: ["apps/shed/docs/media/terminal-phone.png"],
  },
};
