// Academorix file contract:
// Purpose: the Electron main process: wires the hardening, the app:// protocol, the keychain, the bridge, the launcher and
//          the desktop layer (first-run welcome, shell preferences, window menu, badge, notifications).
// Boundary: the only module that imports Electron and @napi-rs/keyring at run time; every decision lives in a tested
//           function under boot/ or functions/. No signing here (ACA-761); no feed URL (CI passes it, plan R3).
// Runtime: Electron main process (ESM).
// Governing contract: ADR 0251 (hardening baseline), ADR 0013 rule 4 (keychain); apps/desktop/README.md.

import { readFileSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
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
  Notification,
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
import { shellBridges } from "./bridges/shell.bridge.ts";
import { APP_ORIGIN, APP_PROTOCOL } from "./constants/origin.constant.ts";
import type { WindowLabel } from "./constants/windows.constant.ts";
import { appIdentity, parseAppEnv } from "./functions/app-env.function.ts";
import { buildCsp } from "./functions/build-csp.function.ts";
import { admitSender } from "./functions/check-sender.function.ts";
import { classifyLink, consoleApexes } from "./functions/classify-link.function.ts";
import { endSession, settlePendingEnd, type EndDeps } from "./functions/end-session.function.ts";
import { sessionKeychain } from "./functions/keychain.function.ts";
import {
  appMenu,
  menuCommand,
  nextZoom,
  SIGNED_OUT,
  type MenuModel,
} from "./functions/app-menu.function.ts";
import { createLauncher, type LauncherPorts } from "./functions/launcher.function.ts";
import { prefsStore, welcomeMarker, type DataFilePort } from "./functions/shell-state.function.ts";
import { callDesktopSignOut, type FetchLike } from "./functions/sign-out-call.function.ts";
import { mainWindowOptions } from "./functions/window-options.function.ts";
import type { MenuRow, MenuState, ShellPrefs } from "./types/shell.type.ts";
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
/** Staging and local builds: Help offers "Show welcome again", and ACADEMORIX_SHOW_WELCOME shows it at launch. */
const testing = env.env !== "production";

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
  /** A link opened or reached the app in this run: the first-run welcome gives way to it. */
  let openedByLink = false;

  // The desktop layer's two small files live in the app's data folder (never web storage): the
  // welcome's "seen" marker and the shell preferences (functions/shell-state.function.ts).
  const dataDir = app.getPath("userData");
  const files: DataFilePort = {
    read: (name) => readFile(join(dataDir, name), "utf8").catch(() => null),
    write: async (name, text) => {
      await mkdir(dataDir, { recursive: true });
      await writeFile(join(dataDir, name), text);
    },
    remove: (name) => rm(join(dataDir, name), { force: true }),
  };
  const warn = (message: string) => console.warn(message);
  const welcome = welcomeMarker(files, {
    testing,
    skip: process.env.ACADEMORIX_SKIP_WELCOME !== undefined,
    warn,
  });
  if (testing && process.env.ACADEMORIX_SHOW_WELCOME !== undefined) await welcome.forget();
  const prefs = prefsStore(files, warn);
  let prefsNow: ShellPrefs = await prefs.get();
  let unread = 0;
  const shown = new Set<Notification>();
  /** The last menu bar the launcher asked for, so turning the tray preference back on shows it again. */
  let trayWanted: { entries: readonly TrayEntry[]; tooltip: string; accelerator: string } | null =
    null;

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

  const launcherPorts: LauncherPorts = {
    platform: process.platform,
    registerShortcut: (accelerator, onPress) => globalShortcut.register(accelerator, onPress),
    unregisterShortcut: (accelerator) => globalShortcut.unregister(accelerator),
    showTray: (entries, tooltip, accelerator) => {
      trayWanted = { entries, tooltip, accelerator };
      if (!prefsNow.tray) return;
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
      trayWanted = null;
      tray?.destroy();
      tray = null;
    },
    reveal,
    send,
    now: () => Date.now(),
    warn: (message) => console.warn(message),
  };
  const launcher = createLauncher(launcherPorts);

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

  // --- the desktop layer: badge, preferences, window menu, notifications -------------------------

  const showBadge = () => {
    app.setBadgeCount(prefsNow.badge ? unread : 0);
  };
  const applyPrefs = (next: ShellPrefs) => {
    prefsNow = next;
    if (!next.tray) {
      tray?.destroy();
      tray = null;
    } else if (trayWanted && !tray) {
      const wanted = trayWanted;
      launcherPorts.showTray(wanted.entries, wanted.tooltip, wanted.accelerator);
    }
    showBadge();
  };

  let menuLabels: Readonly<Record<string, string>> = {};
  let menuState: MenuState = SIGNED_OUT;
  let typing = false;
  const menuModel = (): MenuModel => ({
    platform: process.platform,
    appName: identity.productName,
    state: menuState,
    labels: menuLabels,
    typing,
    testing,
  });
  const nativeRow = (row: MenuRow): MenuItemConstructorOptions => {
    switch (row.kind) {
      case "separator":
        return { type: "separator" };
      case "role":
        return { role: row.role, ...(row.label ? { label: row.label } : {}) };
      case "submenu":
        return { label: row.label, submenu: row.rows.map(nativeRow) };
      case "item":
        return {
          label: row.label,
          enabled: row.enabled,
          ...(row.accelerator ? { accelerator: row.accelerator } : {}),
          click: () => runMenu(row.id),
        };
    }
  };
  const applyMenu = () => {
    const template = appMenu(menuModel()).map((top): MenuItemConstructorOptions => ({
      label: top.label,
      submenu: top.rows.map(nativeRow),
    }));
    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  };
  function runMenu(id: string): void {
    const command = menuCommand(id, menuModel());
    const contents = main && !main.isDestroyed() ? main.webContents : null;
    switch (command.kind) {
      case "page":
        reveal();
        send("desktop:menu", command.id);
        return;
      case "reload":
        contents?.reload();
        return;
      case "zoom":
        contents?.setZoomFactor(nextZoom(contents.getZoomFactor(), command.change));
        return;
      case "open":
        openExternal(command.url);
        return;
      case "show-welcome":
        void welcome.forget().then((forgot) => {
          if (!forgot) return;
          reveal();
          send("desktop:welcome", true);
        });
        return;
      case "none":
        return;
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
      ...shellBridges({
        welcome,
        openedByLink: () => openedByLink,
        prefs,
        applyPrefs,
        openAtLogin: {
          get: () => app.getLoginItemSettings().openAtLogin,
          set: (enabled) => {
            app.setLoginItemSettings({ openAtLogin: enabled });
            const now = app.getLoginItemSettings().openAtLogin;
            return { enabled: now, failed: now !== enabled };
          },
        },
        setBadge: (count) => {
          unread = count;
          showBadge();
        },
        menu: {
          setText: (labels) => {
            menuLabels = { ...menuLabels, ...labels };
            applyMenu();
          },
          setState: (state) => {
            menuState = state;
            if (!state.signedIn) {
              unread = 0;
              showBadge();
            }
            applyMenu();
          },
          setTyping: (now) => {
            if (now === typing) return;
            typing = now;
            applyMenu();
          },
        },
        notify: {
          supported: () => Notification.isSupported(),
          show: (title, body) => {
            const note = new Notification({ title, ...(body ? { body } : {}) });
            // Held until it is clicked or closed, so a collected object never loses its click.
            shown.add(note);
            note.on("click", () => {
              shown.delete(note);
              reveal();
            });
            note.on("close", () => shown.delete(note));
            note.show();
          },
        },
      }),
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
    openedByLink = true;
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
  // The window menu, signed out until the console says otherwise (its words follow the console's language).
  applyMenu();
  showBadge();
  main = createMainWindow();
}
