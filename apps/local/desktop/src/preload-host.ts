import { contextBridge, ipcRenderer, webFrame } from "electron";
import {
  desktopBridgeVersion,
  type DesktopAccount,
  type DesktopHostBridge,
  desktopHostBridgeGlobal,
} from "../../../../packages/apps/src/contracts/desktop.ts";
import { type BridgeReply, desktopChannels } from "./contracts/bridge-channels.ts";
import type { Titlebar } from "./contracts/titlebar.ts";

const server: unknown = ipcRenderer.sendSync(desktopChannels.hostServer);

const call = <A>(request: Record<string, unknown>): Promise<A> =>
  ipcRenderer.invoke(desktopChannels.hostCall, request).then((reply: BridgeReply<A>) => {
    if (reply.ok) return reply.value;
    throw reply.failure;
  });

const listeners = new Set<(account: DesktopAccount) => void>();
ipcRenderer.on(desktopChannels.hostAccount, (_event, account: DesktopAccount) => {
  for (const listener of listeners) listener(account);
});

const installedListeners = new Set<(app: string) => void>();
ipcRenderer.on(desktopChannels.hostInstalled, (_event, app: string) => {
  for (const listener of installedListeners) listener(app);
});

if (typeof server === "string") {
  const bridge: DesktopHostBridge = {
    version: desktopBridgeVersion,
    server,
    installed: (app) => call({ method: "installed", app }),
    install: (app) => call({ method: "install", app }),
    uninstall: (app) => call({ method: "uninstall", app }),
    open: (app) => call({ method: "open", app }),
    permissions: (app) => call({ method: "permissions", app }),
    setPermission: (app, name, state) => call({ method: "setPermission", app, name, state }),
    account: () => call({ method: "account" }),
    watchAccount: (listener) => {
      const own = (account: DesktopAccount) => listener(account);
      listeners.add(own);
      return () => {
        listeners.delete(own);
      };
    },
    watchInstalled: (listener) => {
      const own = (app: string) => listener(app);
      installedListeners.add(own);
      return () => {
        installedListeners.delete(own);
      };
    },
    openAccountMenu: (options) =>
      call({ method: "accountMenu", anchor: options.anchor, settings: options.settings }),
  };
  contextBridge.exposeInMainWorld(desktopHostBridgeGlobal, Object.freeze(bridge));
}

const outsideShell = `
:root[data-desktop-titlebar]:not(:has(.shell)) body { padding-top: var(--desktop-controls-bottom); }
:root[data-desktop-titlebar]:not(:has(.shell)) body::before {
  content: ""; position: fixed; top: 0; left: 0; right: 0;
  height: var(--desktop-controls-bottom); -webkit-app-region: drag;
}
:root[data-desktop-titlebar]:not(:has(.shell)) .min-h-dvh {
  min-height: calc(100dvh - var(--desktop-controls-bottom));
}`;

const withRoot = (use: (root: HTMLElement) => void) => {
  if (document.documentElement !== null) return use(document.documentElement);
  // external: mutation records are delivered before the next render, so the root is marked before first paint.
  const observer = new MutationObserver(() => {
    if (document.documentElement === null) return;
    observer.disconnect();
    use(document.documentElement);
  });
  observer.observe(document, { childList: true });
};

if (location.protocol === "http:") {
  const answer: Titlebar | false = ipcRenderer.sendSync(
    desktopChannels.hostTitlebar,
    location.origin,
  );
  if (answer !== false) {
    const declarations = Object.entries(answer.properties)
      .map(([name, value]) => `${name}: ${value};`)
      .join(" ");
    webFrame.insertCSS(`:root[data-desktop-titlebar] { ${declarations} }${outsideShell}`);
    let shown = answer.shown;
    let mark = (_root: HTMLElement) => {};
    ipcRenderer.on(desktopChannels.hostTitlebar, (_event, next: boolean) => {
      shown = next;
      if (document.documentElement !== null) mark(document.documentElement);
    });
    withRoot((root) => {
      mark = (element) => element.toggleAttribute("data-desktop-titlebar", shown);
      mark(root);
    });
  }
}
