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
import {
  registerBridges,
  registerPeripheralsBridges,
} from "./bridges/generated/dispatch.function.ts";
import { launcherBridges } from "./bridges/launcher.bridge.ts";
import { peripheralsBridges } from "./bridges/peripherals.bridge.ts";
import { shellBridges } from "./bridges/shell.bridge.ts";
import { APP_ORIGIN, APP_PROTOCOL } from "./constants/origin.constant.ts";
import type { WindowLabel } from "./constants/windows.constant.ts";
import { appIdentity, parseAppEnv } from "./functions/app-env.function.ts";
import { buildCsp } from "./functions/build-csp.function.ts";
import { admitSender } from "./functions/check-sender.function.ts";
import { classifyLink, consoleApexes, type Link } from "./functions/classify-link.function.ts";
import { sessionKeychain } from "./functions/keychain.function.ts";
import { guardStart, openThenSettle } from "./functions/pending-end.function.ts";
import {
  appMenu,
  dockRows,
  menuCommand,
  nextZoom,
  SIGNED_OUT,
  type MenuModel,
} from "./functions/app-menu.function.ts";
import { placed } from "./functions/command-list.function.ts";
import { createLauncher, type LauncherPorts } from "./functions/launcher.function.ts";
import {
  notifyMarker,
  prefsStore,
  welcomeMarker,
  type DataFilePort,
} from "./functions/shell-state.function.ts";
import { callDesktopSignOut, type FetchLike } from "./functions/sign-out-call.function.ts";
import { sessionWiring } from "./functions/session-wiring.function.ts";
import { mainWindowOptions } from "./functions/window-options.function.ts";
import {
  academySwitchReader,
  createDeskHardware,
  createKeyRelay,
  deskSessionToken,
  desktopPeripheralsProvider,
  deviceConfigStore,
  fetchMemberConfig,
  mayHearScan,
  nodePrinterIo,
  windowLabelOf,
  type KeyRelay,
} from "./peripherals/index.ts";
import type { MenuRow, MenuState, ShellCommand, ShellPrefs } from "./types/shell.type.ts";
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

/** Opens the main window if it is not open; set by start() once it can (a failed start still shows the app). */
let rescueWindow: (() => void) | null = null;

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  void guardStart({
    start,
    rescue: async () => {
      await app.whenReady();
      rescueWindow?.();
    },
    // The kind of failure only (an error's class name), never its message: that can hold a path.
    report: (kind) => console.error(`desktop: ${kind}`),
  });
}

// Desk hardware (ACA-2792, desktop plan R2): wired beside start(), never inside it. Its own bridges (the generated
// registerPeripheralsBridges, with the sender and window checks of every bridge), its window watch and the scan event.
// Every device stays off until the academy's Ops switch and this desk's own setting are both on.
if (app.hasSingleInstanceLock()) wireDeskHardware();

function wireDeskHardware(): void {
  // Our windows, as Electron reports each browser window main creates (start() keeps its own map; this one is desk
  // hardware's). Only their keystrokes reach the scanner, and only they may call a peripherals bridge.
  const labels = new WeakMap<WebContents, WindowLabel>();
  const relay = createKeyRelay();
  app.on("browser-window-created", (_event, win) => {
    const contents = win.webContents;
    const label = windowLabelOf({ type: contents.getType() });
    if (label === null) return;
    labels.set(contents, label);
    contents.on("before-input-event", (_e, input) =>
      relay.push({
        type: input.type,
        key: input.key,
        isAutoRepeat: input.isAutoRepeat,
        control: input.control,
        meta: input.meta,
        alt: input.alt,
        source: contents.id,
      }),
    );
  });
  void app.whenReady().then(() => startDeskHardware(labels, relay));
}

/** Desk hardware once the app is ready: the switches, the settings, the drivers, the bridges and the scanner. */
async function startDeskHardware(
  labels: WeakMap<WebContents, WindowLabel>,
  relay: KeyRelay,
): Promise<void> {
  const deskDir = app.getPath("userData");
  const deskKeychain = sessionKeychain(
    identity.appId,
    (service, account) => new keyring.AsyncEntry(service, account),
  );
  const hw = createDeskHardware({
    switches: academySwitchReader({
      // Fails closed like the console's token port: no token while a sign-out is marked (u5 launch fix r2).
      readToken: deskSessionToken(deskKeychain),
      fetchConfig: (token) =>
        fetchMemberConfig((url, init) => net.fetch(url, init), env.apiUrl, token),
      now: () => Date.now(),
    }),
    devices: deviceConfigStore(
      {
        read: (name) => readFile(join(deskDir, name), "utf8").catch(() => null),
        write: async (name, text) => {
          await mkdir(deskDir, { recursive: true });
          await writeFile(join(deskDir, name), text);
        },
        remove: (name) => rm(join(deskDir, name), { force: true }),
      },
      (message) => console.warn(message),
    ),
    provider: desktopPeripheralsProvider({
      io: nodePrinterIo,
      keys: relay.source,
      now: () => Date.now(),
    }),
    // A scan goes to the focused window only, when it is ours and its page is the console.
    sendScan: (code) => {
      const win = BrowserWindow.getFocusedWindow();
      if (!win || win.isDestroyed()) return;
      const contents = win.webContents;
      const focus = {
        focused: win.isFocused(),
        pageUrl: contents.getURL() || null,
        window: labels.get(contents) ?? null,
      };
      if (mayHearScan(focus, DESKTOP_EVENTS["peripherals.scan"]))
        contents.send("peripherals.scan", { code });
    },
  });

  registerPeripheralsBridges<IpcMainInvokeEvent>(
    { handle: (channel, listener) => ipcMain.handle(channel, listener) },
    peripheralsBridges(hw),
    (event, key) =>
      admitSender(
        {
          frameUrl: event.senderFrame?.url ?? null,
          isMainFrame: event.senderFrame !== null && event.senderFrame === event.sender.mainFrame,
          window: labels.get(event.sender) ?? null,
        },
        key,
        BRIDGE_WINDOWS,
      ),
    (key) => console.warn(`bridge: refused ${key}`),
  );
  // The academy's switch or this desk's setting may have changed: the scanner follows when a window gains focus.
  app.on("browser-window-focus", () => {
    void hw.refreshScanner();
  });
  app.on("will-quit", () => hw.stopScanner());
  await hw.refreshScanner();
}

/** Notifications kept for their click; macOS never closes one that timed out, so only the latest few are kept. */
const MAX_SHOWN = 20;

async function start(): Promise<void> {
  const windows = new WeakMap<WebContents, WindowLabel>();
  let main: BrowserWindow | null = null;
  let tray: Tray | null = null;
  /** A link opened or reached the app in this run: the first-run welcome gives way to it. */
  let openedByLink = false;
  /** The first window is open: until then a link or an activation only waits for it (one main window, never two). */
  let started = false;
  /** The main window's page has said it listens for links (`shell.ready`); false while a page loads. */
  let pageListening = false;
  /** The latest in-app path a link asked for while no page listened: the next window opens at it, or the page gets it. */
  let heldPath: string | null = null;
  /** Set once the window and the launcher exist; before that a link is only remembered. */
  let followLink: ((link: Link) => void) | null = null;
  rescueWindow = () => {
    if (main && !main.isDestroyed()) return;
    started = true;
    openMainWindow();
  };

  // Deep links: macOS's open-url, a second launch's argument, and this launch's own (Windows, Linux). The listeners are
  // added now, while main.ts first runs and before ready (Electron: will-finish-launching at the latest), so the link that
  // launched the app is not missed; a link that arrives before the window exists opens the window at it.
  const openLink = (raw: string) => {
    openedByLink = true;
    const link = classifyLink(raw, linkRules);
    if (followLink) followLink(link);
    else if (link.kind === "route") heldPath = link.path;
  };
  const linkIn = (argv: readonly string[]) => argv.find((a) => a.startsWith(`${identity.scheme}:`));
  app.on("open-url", (event, url) => {
    event.preventDefault();
    openLink(url);
  });
  app.on("second-instance", (_event, argv) => {
    const link = linkIn(argv);
    if (link) openLink(link);
    else reveal();
  });
  const launchLink = linkIn(process.argv);
  if (launchLink) openLink(launchLink);

  // The desktop layer's small files live in the app's data folder (never web storage): the welcome's
  // "seen" marker, the shell preferences and the notifications' "asked" marker (functions/shell-state.function.ts).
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
  const notifyAsked = notifyMarker(files, warn);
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
  const openMainWindow = () => {
    const path = heldPath ?? "/";
    heldPath = null;
    main = createMainWindow(path);
  };
  function reveal(): void {
    if (!main || main.isDestroyed()) {
      if (started) openMainWindow();
      return;
    }
    if (main.isMinimized()) main.restore();
    main.show();
    main.focus();
    if (process.platform === "darwin") app.focus({ steal: true });
  }
  /** An in-app path: sent to a page that listens; otherwise held for the page (or the window) that comes next. */
  const route = (path: string) => {
    if (main && !main.isDestroyed() && pageListening) {
      reveal();
      send("desktop:navigate", { path });
      return;
    }
    heldPath = path;
    reveal();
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
  /** The commands the console's modules declared (ACA-2856), checked; dropped at sign-out. */
  let commands: readonly ShellCommand[] = [];
  let typing = false;
  const menuModel = (): MenuModel => ({
    platform: process.platform,
    appName: identity.productName,
    state: menuState,
    labels: menuLabels,
    typing,
    testing,
    commands,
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
  /** The window menu, then the menu bar and the Dock menu from the same command list (signed in only). */
  const applyCommands = () => {
    applyMenu();
    const model = menuModel();
    launcher.setCommands(
      placed(model.commands, "tray", model.state.signedIn).map((c) => ({
        id: c.id,
        label: c.label,
      })),
    );
    if (process.platform === "darwin")
      app.dock?.setMenu(Menu.buildFromTemplate(dockRows(model).map(nativeRow)));
  };
  function runMenu(id: string): void {
    const command = menuCommand(id, menuModel());
    const contents = main && !main.isDestroyed() ? main.webContents : null;
    switch (command.kind) {
      case "page":
        reveal();
        send("desktop:menu", command.id);
        return;
      case "command":
        // Only the id goes back; the console runs the command (or nothing, for an id it no longer has).
        reveal();
        send("menu:command", command.id);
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
  // The end-session flow, the launch's pending settle (bounded, counted, never looping) and the fail-closed token port:
  // a token marked "to be ended" never reaches the page (functions/session-wiring.function.ts).
  const auth = sessionWiring({
    keychain,
    callSignOut: (token) => callDesktopSignOut(fetchFn, env.apiUrl, token),
    files,
    wait: (ms) => new Promise((done) => setTimeout(done, ms)),
    sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
    warn,
  });
  const { pending } = auth;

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
        keychain: auth.keychain,
        endSession: auth.endSession,
        settle: auth.settle,
        onSignedOut: () => {
          launcher.clear();
          // Signed out, the menu offers nothing that needs a session and the badge clears, even if the page reloads.
          menuState = SIGNED_OUT;
          commands = [];
          unread = 0;
          applyCommands();
          showBadge();
        },
      }),
      ...launcherBridges(launcher),
      ...shellBridges({
        welcome,
        openedByLink: () => openedByLink,
        pageListening: () => {
          pageListening = true;
          const navigate = heldPath === null ? [] : [heldPath];
          heldPath = null;
          return { navigate };
        },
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
              commands = [];
              unread = 0;
              showBadge();
            }
            applyCommands();
          },
          setCommands: (list) => {
            commands = list;
            applyCommands();
          },
          setTyping: (now) => {
            if (now === typing) return;
            typing = now;
            applyMenu();
          },
        },
        notify: {
          supported: () => Notification.isSupported(),
          marker: notifyAsked,
          show: (title, body) => {
            const note = new Notification({ title, ...(body ? { body } : {}) });
            // Held until it is clicked or closed, so a collected object never loses its click (the oldest goes first).
            for (const old of shown) {
              if (shown.size < MAX_SHOWN) break;
              shown.delete(old);
            }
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

  function createMainWindow(path: string): BrowserWindow {
    const win = new BrowserWindow(
      mainWindowOptions({
        preload: join(HERE, "bridges", "generated", "preload.cjs"),
        devTools: env.env === "development",
        backgroundColor: "#0b0d0c",
        title: identity.productName,
      }),
    );
    windows.set(win.webContents, "main");
    pageListening = false;
    // A new document (a reload, a crash) listens again only once its page says so.
    win.webContents.on("did-navigate", () => {
      if (main === win) pageListening = false;
    });
    win.webContents.on("render-process-gone", () => {
      if (main === win) pageListening = false;
    });
    win.once("ready-to-show", () => win.show());
    win.on("closed", () => {
      if (main !== win) return;
      main = null;
      pageListening = false;
      // On a Mac the app, the shortcut and the menu bar outlive the window: what they send next
      // waits for the new window's console (launcher.function.ts, detach).
      launcher.detach();
    });
    // `path` is a classified in-app path (classifyLink: absolute, no host, scheme or fragment) or "/".
    void win.loadURL(`${APP_ORIGIN}${path}`);
    return win;
  }

  // From here a link goes to the window: a route to the page (or held for it), anything else brings the app forward.
  followLink = (link) => {
    if (link.kind === "route") route(link.path);
    else reveal();
  };
  app.setAsDefaultProtocolClient(identity.scheme);

  app.on("activate", () => reveal());
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
  app.on("will-quit", () => {
    launcher.clear();
    globalShortcut.unregisterAll();
  });

  // The window menu, signed out until the console says otherwise (its words follow the console's language).
  applyMenu();
  showBadge();
  // A link that launched the app (or came while it started) opens the window at its task. The window comes first: a
  // sign-out an earlier run left marked is settled beside it and never holds it back (CTO launch fix, 29 Nov).
  started = true;
  void openThenSettle(openMainWindow, pending);
}
