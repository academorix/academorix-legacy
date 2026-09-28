
import { useTenantContext } from "@academorix/api/react";
import { fullName, initials } from "@academorix/domain";
import { ArrowRightFromSquare, Bars, ChevronsExpandVertical, Magnifier, Moon, Sun } from "@gravity-ui/icons";
import { Button, Dropdown, Kbd, Label, SearchField, Skeleton } from "@heroui/react";
import { Command } from "@heroui-pro/react/command";
import { Sheet } from "@heroui-pro/react/sheet";
import { Sidebar } from "@heroui-pro/react/sidebar";
import { useLocation, useNavigate } from "react-router";
import { useEffect, useMemo, useState, type ReactNode } from "react";

import { useConsoleSession } from "@/lib/console-session";
import { useTenant } from "@academorix/tenancy";
import { ScopeSwitcher } from "@academorix/tenancy/web";
import { useTheme } from "@/lib/theme";

import { WorkspaceLogo } from "./workspace/workspace-picker";
import { WorkspaceSwitcher } from "./workspace/workspace-switcher";

import { useMediaQuery } from "./crud/use-media-query";
import {
  MODULES,
  NAV,
  NAV_ITEMS,
  currentNavItem,
  groupOf,
  type NavEntry,
  type NavItem,
} from "./nav";
import { NotificationBell } from "./notifications/bell";
import { Pictogram } from "./pictogram";
import { SETTINGS_ITEMS } from "./settings/registry";
import { rememberRoute } from "./settings/settings-shell";
import { InitialsAvatar } from "./ui";
import { Wordmark } from "./wordmark";

const ROLE_LABEL: Record<string, string> = {
  owner: "Owner",
  admin: "Admin",
  branch_manager: "Branch manager",
  front_desk: "Front desk",
  finance: "Finance",
};

/** Below this width the sidebar folds into the top bar + a nav sheet (brand rule). */
const WIDE = "(min-width: 900px)";

const matches = (item: NavItem, q: string) =>
  !q ||
  [item.label, ...(item.keywords ?? [])].some((s) => s.toLowerCase().includes(q)) ||
  MODULES[item.module].name.toLowerCase().includes(q);

// --- navigation tree ------------------------------------------------------------------

function NavTree({ filter }: { filter: string }) {
  const { pathname } = useLocation();
  const current = currentNavItem(pathname);
  const q = filter.trim().toLowerCase();

  const [expanded, setExpanded] = useState<Set<string>>(() => {
    const g = current ? groupOf(current.id) : null;
    return new Set(g ? [g] : []);
  });

  // Follow navigation: open the group that holds the current page.
  useEffect(() => {
    const g = current ? groupOf(current.id) : null;
    if (g) setExpanded((s) => (s.has(g) ? s : new Set(s).add(g)));
  }, [current]);

  const entries = useMemo<NavEntry[]>(
    () =>
      NAV.flatMap<NavEntry>((e) => {
        if (e.kind === "link") return matches(e, q) ? [e] : [];
        const groupHit = q && e.label.toLowerCase().includes(q);
        const items = groupHit ? e.items : e.items.filter((i) => matches(i, q));
        return items.length ? [{ ...e, items }] : [];
      }),
    [q],
  );

  // While searching, every group with a hit is open.
  const expandedKeys = q
    ? new Set(entries.filter((e) => e.kind === "group").map((e) => e.id))
    : expanded;

  const toggle = (id: string) =>
    setExpanded((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  if (entries.length === 0)
    return <p className="type-small px-3 py-4 text-muted">No sections match “{filter}”.</p>;

  const leaf = (item: NavItem) => (
    <Sidebar.MenuItem
      key={item.id}
      href={item.href}
      id={item.id}
      isCurrent={current?.id === item.id}
      textValue={item.label}
    >
      <Sidebar.MenuIcon>
        <Pictogram name={item.pictogram} size={16} />
      </Sidebar.MenuIcon>
      <Sidebar.MenuLabel>{item.label}</Sidebar.MenuLabel>
      {item.status === "soon" ? (
        <Sidebar.MenuChip aria-label="New — coming soon" className="flex items-center">
          <span aria-hidden className="size-1.5 rounded-full bg-(--mark)" />
        </Sidebar.MenuChip>
      ) : item.status === "planned" ? (
        <Sidebar.MenuChip
          aria-label={`Planned, ${MODULES[item.module].label}`}
          className="text-[11px] font-medium text-muted tabular-nums"
        >
          {MODULES[item.module].label}
        </Sidebar.MenuChip>
      ) : null}
    </Sidebar.MenuItem>
  );

  return (
    <Sidebar.Menu
      aria-label="Console sections"
      expandedKeys={expandedKeys}
      showGuideLines="hover"
      onExpandedChange={(keys) => !q && setExpanded(new Set([...keys].map(String)))}
    >
      {entries.map((e) =>
        e.kind === "link" ? (
          leaf(e)
        ) : (
          <Sidebar.MenuItem key={e.id} id={e.id} textValue={e.label} onAction={() => toggle(e.id)}>
            <Sidebar.MenuIcon>
              <Pictogram name={e.pictogram} size={16} />
            </Sidebar.MenuIcon>
            <Sidebar.MenuLabel>{e.label}</Sidebar.MenuLabel>
            {e.badge ? (
              <Sidebar.MenuChip className="rounded-sm bg-surface-secondary px-1.5 text-[11px] font-medium text-muted">
                {e.badge}
              </Sidebar.MenuChip>
            ) : null}
            <Sidebar.MenuTrigger>
              <Sidebar.MenuIndicator />
            </Sidebar.MenuTrigger>
            <Sidebar.Submenu>{e.items.map(leaf)}</Sidebar.Submenu>
          </Sidebar.MenuItem>
        ),
      )}
    </Sidebar.Menu>
  );
}

function NavSearch({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <SearchField aria-label="Filter sections" className="w-full" value={value} onChange={onChange}>
      <SearchField.Group>
        <SearchField.SearchIcon />
        <SearchField.Input placeholder="Filter sections" />
        <SearchField.ClearButton />
      </SearchField.Group>
    </SearchField>
  );
}

function AcademyHeader() {
  const ctx = useTenantContext();
  // Name and logo come from TenantProvider (the session's active tenant); the season line
  // from the tenant bootstrap.
  const { tenant } = useTenant();
  const [open, setOpen] = useState(false);
  const season = ctx.data?.seasons.find((s) => s.id === ctx.data?.activeSeasonId);
  const academy = tenant ?? ctx.data?.tenant ?? null;
  return (
    <>
      <button
        aria-haspopup="dialog"
        aria-label={`${academy?.name ?? "Academy"} — switch academy`}
        className="-mx-1.5 flex min-w-0 items-center gap-2.5 rounded-md px-1.5 py-1 text-start hover:bg-surface-secondary focus-visible:outline-2 focus-visible:outline-focus"
        type="button"
        onClick={() => setOpen(true)}
      >
        {academy ? <WorkspaceLogo size={32} workspace={academy} /> : <Skeleton className="size-8 rounded-md" />}
        <span className="min-w-0 flex-1">
          {!academy ? (
            <Skeleton className="h-4 w-32 rounded-sm" />
          ) : (
            <span className="block truncate font-semibold">{academy.name}</span>
          )}
          <span className="type-small block truncate text-muted">
            {season ? season.name : ctx.isPending ? " " : "No active season"}
          </span>
        </span>
        <ChevronsExpandVertical aria-hidden className="size-4 shrink-0 text-muted" />
      </button>
      <WorkspaceSwitcher isOpen={open} onOpenChange={setOpen} />
    </>
  );
}

function NavPanel({
  filter,
  onFilter,
  rail = false,
}: {
  filter: string;
  onFilter: (v: string) => void;
  /** Icon rail (inside Settings): icons + tooltips only. */
  rail?: boolean;
}) {
  return (
    <>
      <Sidebar.Header>
        {rail ? (
          <div className="flex justify-center pt-1">
            <span className="h-6 w-6 overflow-hidden">
              <Wordmark className="h-6 text-[0px]" />
            </span>
          </div>
        ) : (
          <div className="flex flex-col gap-3 px-2 pt-1">
            <Wordmark className="h-5 text-xl" />
            <AcademyHeader />
            <NavSearch value={filter} onChange={onFilter} />
          </div>
        )}
      </Sidebar.Header>
      <Sidebar.Content>
        <Sidebar.Group>
          <NavTree filter={filter} />
        </Sidebar.Group>
      </Sidebar.Content>
      {rail ? null : (
        <Sidebar.Footer>
          <p className="type-caption px-2 text-muted">Academorix console · ⌘K to jump</p>
        </Sidebar.Footer>
      )}
    </>
  );
}

// --- ⌘K ---------------------------------------------------------------------------------

function CommandPalette({
  isOpen,
  onOpenChange,
}: {
  isOpen: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const navigate = useNavigate();
  const groups = useMemo(() => {
    const m = new Map<string, NavItem[]>();
    for (const i of NAV_ITEMS) {
      const g = i.group ?? "Console";
      m.set(g, [...(m.get(g) ?? []), i]);
    }
    return [...m];
  }, []);
  return (
    <Command>
      <Command.Backdrop isOpen={isOpen} onOpenChange={onOpenChange}>
        <Command.Container>
          <Command.Dialog aria-label="Jump to a section">
            <Command.InputGroup aria-label="Search sections">
              <Command.InputGroup.Prefix>
                <Magnifier aria-hidden className="size-4 text-muted" />
              </Command.InputGroup.Prefix>
              <Command.InputGroup.Input placeholder="Jump to… athletes, invoices, waitlist" />
              <Command.InputGroup.ClearButton />
            </Command.InputGroup>
            <Command.List
              aria-label="Sections"
              renderEmptyState={() => "No sections match."}
              onAction={(key) => {
                const k = String(key);
                const href = k.startsWith("settings:")
                  ? `/settings/${k.slice("settings:".length)}`
                  : NAV_ITEMS.find((i) => i.id === k)?.href;
                if (href) {
                  onOpenChange(false);
                  void navigate(href);
                }
              }}
            >
              {groups.map(([g, items]) => (
                <Command.Group key={g} heading={g}>
                  {items.map((i) => (
                    <Command.Item
                      key={i.id}
                      id={i.id}
                      textValue={[i.label, g, ...(i.keywords ?? [])].join(" ")}
                    >
                      <Pictogram className="shrink-0 text-muted" name={i.pictogram} size={16} />
                      <span className="flex-1 truncate">{i.label}</span>
                      {i.status === "soon" ? (
                        <span className="type-small text-muted">Coming soon</span>
                      ) : i.status !== "live" ? (
                        <span className="type-small text-muted tabular-nums">
                          {MODULES[i.module].label}
                          {i.status === "planned" ? " · planned" : ""}
                        </span>
                      ) : null}
                    </Command.Item>
                  ))}
                </Command.Group>
              ))}
              <Command.Group heading="Settings">
                {SETTINGS_ITEMS.map((i) => (
                  <Command.Item
                    key={i.id}
                    id={`settings:${i.id}`}
                    textValue={["Settings", i.label, i.description, ...(i.keywords ?? [])].join(" ")}
                  >
                    <i.icon aria-hidden className="size-4 shrink-0 text-muted" />
                    <span className="flex-1 truncate">{i.label}</span>
                    <span className="type-small text-muted">{i.level === "tenant" ? "Academy" : "Branch"}</span>
                  </Command.Item>
                ))}
              </Command.Group>
            </Command.List>
          </Command.Dialog>
        </Command.Container>
      </Command.Backdrop>
    </Command>
  );
}

// --- top bar pieces ------------------------------------------------------------------------

function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const dark = mounted && resolvedTheme === "dark";
  return (
    <Button
      isIconOnly
      aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
      size="sm"
      variant="ghost"
      onPress={() => setTheme(dark ? "light" : "dark")}
    >
      {dark ? <Sun aria-hidden className="size-4" /> : <Moon aria-hidden className="size-4" />}
    </Button>
  );
}

function UserMenu() {
  const { me, signOut } = useConsoleSession();
  const navigate = useNavigate();
  if (!me) return null;
  const name = fullName(me.user);
  return (
    <Dropdown>
      <Button aria-label={`Account: ${name}`} className="gap-2 px-1.5" size="sm" variant="ghost">
        <InitialsAvatar className="size-7" text={initials(me.user)} />
        <span className="hidden text-start lg:block">
          <span className="block text-sm leading-tight font-semibold">{name}</span>
          <span className="block text-xs leading-tight text-muted">
            {me.consoleRole ? (ROLE_LABEL[me.consoleRole] ?? me.consoleRole) : ""}
          </span>
        </span>
      </Button>
      <Dropdown.Popover placement="bottom end">
        <div className="px-3 pt-2 pb-1">
          <p className="text-sm font-semibold">{name}</p>
          <p className="text-xs text-muted">{me.user.email}</p>
        </div>
        <Dropdown.Menu
          aria-label="Account"
          onAction={(key) => {
            if (key === "sign-out") void signOut().then(() => navigate("/sign-in", { replace: true }));
          }}
        >
          <Dropdown.Item id="sign-out" textValue="Sign out" variant="danger">
            <ArrowRightFromSquare aria-hidden className="size-4" />
            <Label>Sign out</Label>
          </Dropdown.Item>
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}

/**
 * Console app shell. ≥900px: a nested, searchable HeroUI Pro sidebar. Below 900px the
 * sidebar folds into the top bar; its menu button opens the same nav in a Sheet. ⌘K (or
 * Ctrl+K) opens the command palette to jump to any section from anywhere.
 */
export function ConsoleShell({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const wide = useMediaQuery(WIDE);
  // Settings collapses the primary sidebar to its icon rail (only while inside settings).
  const inSettings = pathname === "/settings" || pathname.startsWith("/settings/");
  useEffect(() => rememberRoute(pathname, search), [pathname, search]);
  const [filter, setFilter] = useState("");
  const [sheetOpen, setSheetOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  // Close the nav sheet once a destination is chosen.
  useEffect(() => setSheetOpen(false), [pathname]);
  useEffect(() => {
    if (wide) setSheetOpen(false);
  }, [wide]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <Sidebar.Provider
      collapsible="icon"
      navigate={(href: string) => void navigate(href)}
      // Below 900px the sidebar is replaced by the menu sheet, so only collapse when wide.
      open={!(inSettings && wide)}
      toggleShortcut={false}
      onOpenChange={() => undefined}
    >
      <Sidebar aria-label="Console navigation" className="max-[899px]:!hidden">
        <NavPanel filter={inSettings && wide ? "" : filter} rail={inSettings && wide} onFilter={setFilter} />
      </Sidebar>

      <Sheet isOpen={sheetOpen} placement="left" onOpenChange={setSheetOpen}>
        <Sheet.Backdrop>
          <Sheet.Content className="h-dvh w-[86vw] max-w-xs">
            <Sheet.Dialog aria-label="Navigation" className="flex h-full flex-col">
              <Sheet.Header className="flex flex-row items-center justify-between pt-[max(0.75rem,env(safe-area-inset-top))]">
                <Sheet.Heading className="type-label text-muted">Menu</Sheet.Heading>
                <Sheet.CloseTrigger />
              </Sheet.Header>
              <Sheet.Body className="flex min-h-0 flex-1 flex-col p-0">
                <div className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-[env(safe-area-inset-bottom)]">
                  <NavPanel filter={filter} onFilter={setFilter} />
                </div>
              </Sheet.Body>
            </Sheet.Dialog>
          </Sheet.Content>
        </Sheet.Backdrop>
      </Sheet>

      <Sidebar.Main className="min-w-0">
        <header className="sticky top-0 z-20 flex min-h-14 items-center gap-1.5 border-b border-separator bg-background/90 px-3 pt-[env(safe-area-inset-top)] backdrop-blur sm:px-4">
          {!wide ? (
            <>
              <Button
                isIconOnly
                aria-expanded={sheetOpen}
                aria-label="Open navigation"
                size="sm"
                variant="ghost"
                onPress={() => setSheetOpen(true)}
              >
                <Bars aria-hidden className="size-5" />
              </Button>
              <div className="min-w-0 flex-1">
                <Wordmark className="h-4 text-base" />
              </div>
            </>
          ) : (
            <div className="flex-1" />
          )}
          {/* Filters every list to a scope inside the caller's grants; hidden with one scope. */}
          <ScopeSwitcher className="me-1" label="Scope" />
          <Button
            aria-label="Jump to a section (Command K)"
            className={wide ? "min-w-56 justify-start text-muted" : undefined}
            isIconOnly={!wide}
            size="sm"
            variant={wide ? "secondary" : "ghost"}
            onPress={() => setPaletteOpen(true)}
          >
            <Magnifier aria-hidden className="size-4" />
            {wide ? (
              <>
                <span className="flex-1 text-start">Jump to…</span>
                <Kbd className="ms-auto">
                  <Kbd.Abbr keyValue="command" />
                  <Kbd.Content>K</Kbd.Content>
                </Kbd>
              </>
            ) : null}
          </Button>
          <NotificationBell />
          <ThemeToggle />
          <UserMenu />
        </header>
        {inSettings ? (
          // The settings shell brings its own secondary sidebar and centred column.
          children
        ) : (
          <div className="mx-auto w-full max-w-7xl px-4 py-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-6 lg:px-8">
            {children}
          </div>
        )}
      </Sidebar.Main>

      <CommandPalette isOpen={paletteOpen} onOpenChange={setPaletteOpen} />
    </Sidebar.Provider>
  );
}
