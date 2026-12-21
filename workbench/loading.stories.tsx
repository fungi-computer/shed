import { useState } from "react";
import { createCapabilityRegistry } from "@fungi.computer/agar";
import { computerList } from "@fungi.computer/agar/computer";
import { createQueryClient } from "@fungi.computer/agar/query";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@fungi.computer/caps/components/toaster";
import { ComputerPage } from "../src/computers/computer-page.js";
import { FilesTab } from "../src/computers/files-tab.js";
import { createShedFixture } from "./fixtures.js";
import { createChromeHost } from "./chrome-host.js";
import "../src/shed.css";

export default { title: "Shed loading" };
/** Ordinary Computer file reads: one failed refresh between successful reads. */
function FileRefresh({ empty }: { empty: boolean }) {
  const [host] = useState(createChromeHost);
  const [client] = useState(createQueryClient);
  const [tab, setTab] = useState("files");
  const [app] = useState(() => {
    const capabilities = createCapabilityRegistry();
    let reads = 0;
    capabilities.provide(computerList, {
      list: async ({ path }) => {
        reads += 1;
        await new Promise((resolve) => setTimeout(resolve, 600));
        if (reads === 2) throw new Error("Private fixture read failure");
        return {
          path,
          entries: empty
            ? []
            : [
                { name: "result.txt", type: "file", size: 12, modifiedAt: 1 },
                ...(reads >= 3
                  ? [
                      {
                        name: "fresh.txt",
                        type: "file" as const,
                        size: 8,
                        modifiedAt: 2,
                      },
                    ]
                  : []),
              ],
          nextOffset: null,
        };
      },
    });
    const fixture = createShedFixture({ terminal: false });
    return {
      ...fixture.app,
      capabilities,
      window: { ...fixture.app.window, navigation: host.navigation },
      ui: { ...fixture.app.ui, ...host.status },
    };
  });
  return (
    <QueryClientProvider client={client}>
      <host.Frame>
        <Toaster
          position="bottom-right"
          swipeDirections={["right", "bottom"]}
        />
        <ComputerPage
          app={app}
          computerId="Workbench"
          name="field-notes"
          runtime={null}
          facts={[]}
          tab={tab}
          onTabChange={setTab}
          terminal={<div className="p-sm font-mono">field-notes $</div>}
          tabs={[
            {
              id: "files",
              label: "Files",
              content: (
                <FilesTab app={app} computerId="Workbench" active={false} />
              ),
            },
          ]}
        />
      </host.Frame>
    </QueryClientProvider>
  );
}

export function Refresh() {
  return <FileRefresh empty={false} />;
}
export function EmptyRefresh() {
  return <FileRefresh empty />;
}
