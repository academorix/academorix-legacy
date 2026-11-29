// Academorix file contract:
// Purpose: the Electron main process: wires the hardening, the app:// protocol, the keychain, the bridge and the launcher.
// Boundary: the only module that imports Electron and @napi-rs/keyring at run time; every decision lives in a tested
//           function under boot/ or functions/. No signing here (ACA-761); no feed URL (CI passes it, plan R3).
// Runtime: Electron main process (ESM).
// Governing contract: ADR 0251 (hardening baseline), ADR 0013 rule 4 (keychain); apps/desktop/README.md.

import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import keyring from "@napi-rs/keyring";
import {
  app,
  BrowserWindow,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  net,
  protocol,
  session,
  shell,
  Tray,
  type IpcMainInvokeEvent,
  type MenuItemConstructorOptions,
  type WebContents,
} from "electron";

import { guardContents } from "./boot/harden-contents.function.ts";
import { hardenSession } from "./boot/harden-session.function.ts";
import { answerAppRequest } from "./boot/register-app-protocol.function.ts";
import { authBridges } from "./bridges/auth.bridge.ts";
import {
  BRIDGE_WINDOWS,
  DESKTOP_EVENTS,
  type DesktopEvent,
} from "./bridges/generated/allow-list.constant.ts";
import { registerBridges } from "./bridges/generated/dispatch.function.ts";
import { launcherBridges } from "./bridges/launcher.bridge.ts";
import { APP_ORIGIN, APP_PROTOCOL } from "./constants/origin.constant.ts";
import type { WindowLabel } from "./constants/windows.constant.ts";
import { appIdentity, parseAppEnv } from "./functions/app-env.function.ts";
import { buildCsp } from "./functions/build-csp.function.ts";
import { admitSender } from "./functions/check-sender.function.ts";
import { classifyLink, consoleApexes } from "./functions/classify-link.function.ts";
import { endSession, settlePendingEnd, type EndDeps } from "./functions/end-session.function.ts";
import { sessionKeychain } from "./functions/keychain.function.ts";
import { createLauncher } from "./functions/launcher.function.ts";
import { callDesktopSignOut, type FetchLike } from "./functions/sign-out-call.function.ts";
import { mainWindowOptions } from "./functions/window-options.function.ts";
import type { TrayEntry } from "./types/today.type.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const APP_ROOT = join(HERE, "..");
const RENDERER_ROOT = join(APP_ROOT, "renderer");

/** The build facts, or null when the file is missing or not JSON (the app then refuses to start). */
function readBuildFacts(): unknown {
  try {
    return JSON.parse(readFileSync(join(HERE, "app-env.json"), "utf8"));
  } catch {
    return null;
  }
}

const facts = parseAppEnv(readBuildFacts());
if (!facts.ok) {
  console.error(`app-env.json is not usable (${facts.error}); the app will not start.`);
  app.exit(1);
  throw new Error("app-env");
}
const env = facts.value;
const identity = appIdentity(env.env);
const linkRules = { scheme: identity.scheme, apexes: consoleApexes(env.consoleApex) };
const csp = buildCsp(env);

// Before ready: sandbox every renderer, and make app:// a standard, secure origin.
app.enableSandbox();
app.setName(identity.productName);
app.setAppUserModelId(identity.appId);
app.userAgentFallback = `${app.userAgentFallback} AcademorixDesktop/${env.version}`;
protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_PROTOCOL,
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
  },
]);

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  void start();
}

async function start(): Promise<void> {
  const windows = new WeakMap<WebContents, WindowLabel>();
  let main: BrowserWindow | null = null;
  let tray: Tray | null = null;

  const send = (event: DesktopEvent, payload: unknown) => {
    if (!main || main.isDestroyed()) return;
    if (!DESKTOP_EVENTS[event].includes("main")) return;
    main.webContents.send(event, payload);
  };
  const reveal = () => {
    if (!main || main.isDestroyed()) {
      main = createMainWindow();
      return;
    }
    if (main.isMinimized()) main.restore();
    main.show();
    main.focus();
    if (process.platform === "darwin") app.focus({ steal: true });
  };
  const route = (path: string) => {
    reveal();
    send("desktop:navigate", { path });
  };
  const openExternal = (url: string) => {
    void shell.openExternal(url);
  };

  const launcher = createLauncher({
    platform: process.platform,
    registerShortcut: (accelerator, onPress) => globalShortcut.register(accelerator, onPress),
    unregisterShortcut: (accelerator) => globalShortcut.unregister(accelerator),
    showTray: (entries, tooltip, accelerator) => {
      if (!tray) {
        // The Tauri tray's 64 px template, drawn at menu bar size (macOS tints a template image itself).
        const icon = nativeImage
          .createFromPath(join(APP_ROOT, "assets", "trayTemplate.png"))
          .resize({ width: 16, height: 16 });
        icon.setTemplateImage(true);
        tray = new Tray(icon);
      }
      tray.setToolTip(tooltip);
      tray.setContextMenu(Menu.buildFromTemplate(entries.map((e) => menuItem(e, accelerator))));
    },
    hideTray: () => {
      tray?.destroy();
      tray = null;
    },
    reveal,
    send,
    now: () => Date.now(),
    warn: (message) => console.warn(message),
  });

  function menuItem(entry: TrayEntry, accelerator: string): MenuItemConstructorOptions {
    switch (entry.kind) {
      case "separator":
        return { type: "separator" };
      case "heading":
        return { label: entry.label, enabled: false };
      case "note":
        return { label: entry.label, enabled: false };
      case "item":
        return {
          label: entry.label,
          ...(entry.shortcut ? { accelerator, registerAccelerator: false } : {}),
          click: () => launcher.run(entry.action),
        };
    }
  }

  const keychain = sessionKeychain(
    identity.appId,
    (service, account) => new keyring.AsyncEntry(service, account),
  );
  const fetchFn: FetchLike = (url, init) => net.fetch(url, init);
  const endDeps: EndDeps = {
    readToken: () => keychain.token.get(),
    clear: () => keychain.clear(),
    setEnding: (on) => keychain.ending.set(on),
    getEnding: () => keychain.ending.get(),
    callSignOut: (token) => callDesktopSignOut(fetchFn, env.apiUrl, token),
    sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
  };

  await app.whenReady();

  hardenSession(
    {
      setPermissionRequestHandler: (handler) =>
        session.defaultSession.setPermissionRequestHandler((_contents, permission, done) =>
          handler(permission, done),
        ),
      setPermissionCheckHandler: (handler) =>
        session.defaultSession.setPermissionCheckHandler((_contents, permission) =>
          handler(permission),
        ),
      setDevicePermissionHandler: (handler) =>
        session.defaultSession.setDevicePermissionHandler(() => handler()),
      onWillDownload: (handler) =>
        session.defaultSession.on("will-download", (_event, item) => handler(() => item.cancel())),
      onDocumentHeaders: (handler) =>
        session.defaultSession.webRequest.onHeadersReceived(
          { urls: ["<all_urls>"], types: ["mainFrame", "subFrame"] },
          (details, done) => done({ responseHeaders: handler(details.responseHeaders ?? {}) }),
        ),
    },
    csp,
  );

  protocol.handle(APP_PROTOCOL, async (request) => {
    const answer = await answerAppRequest(request.url, RENDERER_ROOT, csp, {
      read: (absolute) => readFile(absolute).catch(() => null),
    });
    return new Response(answer.body, { status: answer.status, headers: answer.headers });
  });

  app.on("web-contents-created", (_event, contents) => {
    guardContents(
      {
        onNavigate: (listener) => {
          contents.on("will-navigate", (e) => listener(e.url, () => e.preventDefault()));
          contents.on("will-frame-navigate", (e) => listener(e.url, () => e.preventDefault()));
          contents.on("will-redirect", (e) => listener(e.url, () => e.preventDefault()));
        },
        onAttachWebview: (listener) => {
          contents.on("will-attach-webview", (e) => listener(() => e.preventDefault()));
        },
        setWindowOpenHandler: (handler) =>
          contents.setWindowOpenHandler((details) => {
            handler(details.url);
            return { action: "deny" };
          }),
      },
      { rules: linkRules, openExternal, route },
    );
  });

  registerBridges<IpcMainInvokeEvent>(
    { handle: (channel, listener) => ipcMain.handle(channel, listener) },
    [
      ...authBridges({
        keychain,
        endSession: () => endSession(endDeps),
        settle: () => settlePendingEnd(endDeps),
        onSignedOut: () => launcher.clear(),
      }),
      ...launcherBridges(launcher),
    ],
    (event, key) =>
      admitSender(
        {
          frameUrl: event.senderFrame?.url ?? null,
          isMainFrame: event.senderFrame !== null && event.senderFrame === event.sender.mainFrame,
          window: windows.get(event.sender) ?? null,
        },
        key,
        BRIDGE_WINDOWS,
      ),
    (key) => console.warn(`bridge: refused ${key}`),
  );

  function createMainWindow(): BrowserWindow {
    const win = new BrowserWindow(
      mainWindowOptions({
        preload: join(HERE, "bridges", "generated", "preload.cjs"),
        devTools: env.env === "development",
        backgroundColor: "#0b0d0c",
        title: identity.productName,
      }),
    );
    windows.set(win.webContents, "main");
    win.once("ready-to-show", () => win.show());
    win.on("closed", () => {
      if (main !== win) return;
      main = null;
      // On a Mac the app, the shortcut and the menu bar outlive the window: what they send next
      // waits for the new window's console (launcher.function.ts, detach).
      launcher.detach();
    });
    void win.loadURL(`${APP_ORIGIN}/`);
    return win;
  }

  // Deep links: a second launch's argument, and macOS's open-url, both go through the classifier.
  const openLink = (raw: string) => {
    const link = classifyLink(raw, linkRules);
    if (link.kind === "route") route(link.path);
    else reveal();
  };
  app.on("second-instance", (_event, argv) => {
    const link = argv.find((a) => a.startsWith(`${identity.scheme}:`));
    if (link) openLink(link);
    else reveal();
  });
  app.on("open-url", (event, url) => {
    event.preventDefault();
    openLink(url);
  });
  app.setAsDefaultProtocolClient(identity.scheme);

  app.on("activate", () => reveal());
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
  app.on("will-quit", () => {
    launcher.clear();
    globalShortcut.unregisterAll();
  });

  // A sign-out an earlier run could not finish is settled before the console asks for a session.
  await settlePendingEnd(endDeps);
  main = createMainWindow();
}
