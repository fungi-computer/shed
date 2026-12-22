import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@fungi.computer/caps/components/dropdown-menu";
import { IconButton } from "@fungi.computer/caps/components/icon-button";
import { Ellipsis } from "lucide-react";
import { useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import type {
  AppNavigationState,
  HostNavigation,
  AppNavigationActivationHandler,
  AppStatusItem,
  AppStatusActionHandler,
} from "@fungi.computer/agar";
import {
  WindowFrame,
  WindowHeader,
  WindowBody,
  WindowActions,
} from "@fungi.computer/caps/components/window";
import {
  AppStatusBar,
  AppStatusControl,
  StatusBarPicker,
} from "@fungi.computer/caps/blocks/app-status-bar";
import { Sigil } from "@fungi.computer/sigils";

type ChromeState = {
  navigation: AppNavigationState;
  status: readonly AppStatusItem[];
};

/** A data-only host for the real Shed workbench, using the production Caps bars. */
export function createChromeHost(computerName = "field-notes") {
  let state: ChromeState = {
    navigation: { canGoBack: false, canGoForward: false },
    status: [],
  };
  let activate: AppNavigationActivationHandler | undefined;
  let useStatus: AppStatusActionHandler | undefined;
  const listeners = new Set<() => void>();
  const emit = () => {
    for (const listener of listeners) listener();
  };
  const navigation: HostNavigation = {
    publish: (next) => {
      state = { ...state, navigation: next };
      emit();
      return Promise.resolve();
    },
    onBack: () => () => undefined,
    onForward: () => () => undefined,
    onActivate: (handler) => {
      activate = handler;
      return () => {
        activate = undefined;
      };
    },
  };
  const status = {
    reportStatus: (items: readonly AppStatusItem[]) => {
      state = { ...state, status: items };
      emit();
      return Promise.resolve();
    },
    onStatusAction: (handler: AppStatusActionHandler) => {
      useStatus = handler;
      return () => {
        useStatus = undefined;
      };
    },
  };
  function Frame({
    children,
    fit = "viewport",
  }: {
    children: ReactNode;
    fit?: "viewport" | "container";
  }) {
    const current = useSyncExternalStore(
      (listener) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
      () => state,
    );
    const phone = useSyncExternalStore(
      (listener) => {
        const media = matchMedia("(max-width: 640px)");
        media.addEventListener("change", listener);
        return () => {
          media.removeEventListener("change", listener);
        };
      },
      () => matchMedia("(max-width: 640px)").matches,
    );
    const [footer, setFooter] = useState<HTMLSpanElement | null>(null);
    const nav = current.navigation;
    const views = useMemo(
      () =>
        nav.views?.map((item) => ({
          ...item,
          icon: item.icon ? <Sigil name={item.icon} size={14} /> : undefined,
        })),
      [nav.views],
    );
    const floating =
      new URLSearchParams(location.search).get("floating") === "1";
    return (
      <div
        className={`grid w-full place-items-center bg-base-200 ${fit === "container" ? "h-full" : "h-dvh"}`}
      >
        <WindowFrame
          active
          floating={floating}
          style={{
            display: "flex",
            flexDirection: "column",
            width: floating ? 600 : "100%",
            height: floating ? 480 : "100%",
          }}
        >
          <WindowHeader
            title="Shed"
            icon={<Sigil name="computer" size={14} />}
            density={floating ? "regular" : "compact"}
            views={views ?? []}
            view={nav.view ?? ""}
            overflowContainer={footer}
            primary={nav.primary ?? []}
            menu={nav.menu ?? []}
            status={nav.status ?? []}
            popover={document.body}
            onView={(viewId) => {
              void activate?.({ kind: "view", viewId });
            }}
            onAction={(actionId) => {
              void activate?.({ kind: "action", actionId });
            }}
            actions={
              phone ? (
                <DropdownMenu modal={false}>
                  <DropdownMenuTrigger
                    render={
                      <IconButton
                        icon={<Ellipsis />}
                        aria-label="More for Shed"
                      />
                    }
                  />
                  <DropdownMenuContent container={document.body} align="end">
                    <DropdownMenuItem>Maximize window</DropdownMenuItem>
                    <DropdownMenuItem>Minimize window</DropdownMenuItem>
                    <DropdownMenuItem>Close window</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : (
                <WindowActions
                  title="Shed"
                  floating={floating}
                  onToggleFloating={() => undefined}
                  onToggleMaximize={() => undefined}
                  onMinimize={() => undefined}
                  onClose={() => undefined}
                />
              )
            }
          />
          <WindowBody>{children}</WindowBody>
          <AppStatusBar
            attachment={
              <StatusBarPicker
                noun="Computer"
                pluralNoun="Computers"
                accessibleLabel="Choose Computer for Shed"
                icon={<Sigil name="computer" size={16} />}
                options={[
                  { id: "Workbench", label: computerName },
                  { id: "canopy", label: "canopy" },
                ]}
                value="Workbench"
                onSelect={() => undefined}
              />
            }
          >
            {current.status.map((item) => (
              <AppStatusControl
                key={item.id}
                item={item}
                container={document.body}
                onUse={(_key, optionId) => {
                  const action =
                    optionId === undefined
                      ? { itemId: item.id }
                      : { itemId: item.id, optionId };
                  void useStatus?.(action);
                }}
              />
            ))}
            <span ref={setFooter} className="caps-window-secondary" />
          </AppStatusBar>
        </WindowFrame>
      </div>
    );
  }
  return { navigation, status, Frame };
}
