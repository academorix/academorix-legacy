import { isApiError } from "@academorix/api";
import type { ConnectorGrant } from "@academorix/api";
import {
  useAddOnRequests,
  useConnectorConsent,
  useConnectorGrants,
  useCreateConnectorGrant,
  useRevokeConnectorGrant,
} from "@academorix/api/react";
import {
  ArrowLeft,
  Calendar,
  CircleCheck,
  type CircleInfo,
  CircleXmark,
  Clock,
  Code,
  Comments,
  CreditCard,
  Pulse,
  Receipt,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { appsStoreOpen } from "@academorix/domain";
import { Button, Card, Label, SearchField, Switch, Tabs } from "@heroui/react";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";

import {
  ActionButton,
  placeActions,
  useActionRunner,
  type ActionDef,
} from "@/components/platform/actions";
import { CopyValue } from "@/components/platform/copy-value";
import { EmptyState } from "@/components/platform/empty-state";
import { Notice } from "@/components/platform/notice";
import { StatusChip, type StatusTone } from "@/components/platform/status";
import { APP_ENV } from "@/functions/config.function";
import { useT, useTn } from "@/components/i18n/i18n";

import { formatWhen } from "../audit/kit";
import { SettingsCard, SettingsPage } from "../settings/kit";
import { ErrorNote, RowsSkeleton } from "../ui";

import { AppRequests } from "./install-requests";

import {
  chosenScopes,
  defaultScopes,
  capabilityProviders,
  capabilityUnlocked,
  grantState,
  installAction,
  isInstalled,
  knownScope,
  matchApps,
  parseCategory,
  parseConsentParams,
  scopeAccess,
  shelves,
  sortGrants,
  yourApps,
  type AppCategory,
  type AppEntry,
  type AppStatus,
  type GrantState,
} from "./apps-model";

/*
 * Apps (R1-72): the one place an academy finds, connects and reviews apps. Built-in apps and
 * outside apps share it. It has four views inside the existing /settings/integrations page, each
 * driven by the address so a link opens it: the store front (shelves, search), a category
 * (`?category=`), "your apps" (`?tab=yours`: apps in use and the outside apps with access) and
 * the approval of an outside app (`?client=&name=`, a review of exactly what it may read or
 * change). Price, plan and the add-on purchase are the server's to answer: an app is added from its
 * install drawer (`/apps/<appId>`, install-drawer.tsx, ACA-2606), and staff requests to add one sit
 * in the Requests tab (`?tab=requests`, owners only). One app's own page is the connector detail page,
 * which adds "what it provides" from `AppProvides`.
 */

type Icon = typeof CircleInfo;

const k = (part: string) => `console.apps.r172.${part}` as AcademorixMessageKey;

const CATEGORY_ICON: Record<AppCategory, Icon> = {
  payments: CreditCard,
  messaging: Comments,
  scheduling: Calendar,
  performance: Pulse,
  developer: Code,
  finance: Receipt,
};

const STATUS_LOOK: Record<Exclude<AppStatus, "unknown">, { tone: StatusTone; icon: Icon }> = {
  connected: { tone: "success", icon: CircleCheck },
  attention: { tone: "warning", icon: TriangleExclamation },
  off: { tone: "default", icon: CircleXmark },
  soon: { tone: "default", icon: Clock },
};

function AppStatusChip({ status }: { status: AppStatus }) {
  const t = useT();
  if (status === "unknown") return null;
  const { tone, icon } = STATUS_LOOK[status];
  return (
    <StatusChip
      icon={icon}
      label={t(`console.settings.connectors.status.${status}` as AcademorixMessageKey)}
      tone={tone}
    />
  );
}

const appHref = (a: AppEntry) => `/settings/integrations/${a.id}`;

/** One app on a shelf or in a result list: name, what it does, state in words, one action. */
function AppCard({ app }: { app: AppEntry }) {
  const t = useT();
  const navigate = useNavigate();
  const I = CATEGORY_ICON[app.category];
  const action = installAction(app);
  const body = (
    <>
      <span className="flex w-full items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2 font-semibold">
          <I aria-hidden className="size-4 shrink-0 text-muted" />
          <span className="truncate">{app.name}</span>
        </span>
        <AppStatusChip status={app.status} />
      </span>
      <span className="type-small line-clamp-2 text-muted">{app.description}</span>
      {app.reason ? <span className="type-small text-warning">{app.reason}</span> : null}
    </>
  );
  return (
    <Card className="h-full p-0">
      {app.status === "soon" ? (
        <div className="flex h-full w-full flex-col gap-2 p-4 opacity-70">{body}</div>
      ) : (
        <div className="flex h-full w-full flex-col">
          <Link
            aria-label={t(k("open"), { name: app.name })}
            className="flex min-h-11 w-full flex-1 flex-col gap-2 rounded-surface p-4 text-start outline-none focus-visible:ring-2 focus-visible:ring-focus"
            to={appHref(app)}
          >
            {body}
          </Link>
          {action === "none" ? null : (
            <div className="px-4 pb-4">
              <Button
                aria-label={t(k(action === "connect" ? "connectNamed" : "manageNamed"), {
                  name: app.name,
                })}
                className="min-h-11 sm:min-h-0"
                size="sm"
                variant={action === "connect" ? "primary" : "secondary"}
                onPress={() => void navigate(app.configHref!)}
              >
                {t(k(action === "connect" ? "connect" : "manage"))}
              </Button>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

function AppGrid({ apps, label }: { apps: readonly AppEntry[]; label: string }) {
  return (
    <ul aria-label={label} className="grid gap-3 sm:grid-cols-2">
      {apps.map((a) => (
        <li key={a.id}>
          <AppCard app={a} />
        </li>
      ))}
    </ul>
  );
}

export function AppsStore({ apps }: { apps: readonly AppEntry[] }) {
  const t = useT();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState("");
  const consent = parseConsentParams(params);
  const category = parseCategory(params.get("category"));
  // Requests (ACA-2606): staff asked the owners to add an app. Only whoever the server lets read
  // the list sees the tab (`settings.billing.manage`); anyone else gets no tab, not an error. Not
  // asked at all in a production build while the Apps store is closed there.
  const requests = useAddOnRequests(appsStoreOpen(APP_ENV === "production"));
  const seesRequests = requests.isSuccess;
  const asked = params.get("tab");
  const tab =
    asked === "yours" ? "yours" : asked === "requests" && seesRequests ? "requests" : "discover";
  const tabs = seesRequests
    ? (["discover", "yours", "requests"] as const)
    : (["discover", "yours"] as const);

  const go = (next: Record<string, string | null>) => {
    const p = new URLSearchParams(params);
    for (const [key, value] of Object.entries(next)) {
      if (value === null) p.delete(key);
      else p.set(key, value);
    }
    setParams(p, { replace: true });
  };
  const closeConsent = () => go({ client: null, name: null });

  return (
    <SettingsPage description={t(k("description"))} title={t(k("title"))}>
      {consent ? (
        <ConsentReview client={consent.client} name={consent.name} onClose={closeConsent} />
      ) : null}
      <Tabs
        selectedKey={tab}
        onSelectionChange={(key) =>
          go({
            tab: key === "yours" ? "yours" : key === "requests" ? "requests" : null,
            category: null,
          })
        }
      >
        <Tabs.ListContainer>
          <Tabs.List aria-label={t(k("title"))}>
            {tabs.map((id) => (
              <Tabs.Tab key={id} id={id}>
                {id === "requests" ? t("console.apps.install.requests.title") : t(k(`tab.${id}`))}
                {id === "requests" && requests.data && requests.data.requests.length > 0 ? (
                  <span
                    aria-label={t("console.apps.install.requests.count", {
                      count: requests.data.requests.length,
                    })}
                    className="type-caption ms-1.5 rounded-full bg-surface-secondary px-1.5 tabular-nums"
                  >
                    {requests.data.requests.length}
                  </span>
                ) : null}
                <Tabs.Indicator />
              </Tabs.Tab>
            ))}
          </Tabs.List>
        </Tabs.ListContainer>
        <Tabs.Panel className="space-y-5 pt-4" id="discover">
          {category ? (
            <CategoryView apps={apps} category={category} />
          ) : (
            <StoreFront apps={apps} q={q} setQ={setQ} />
          )}
        </Tabs.Panel>
        <Tabs.Panel className="space-y-5 pt-4" id="yours">
          <YourApps apps={apps} />
        </Tabs.Panel>
        {requests.data ? (
          <Tabs.Panel className="space-y-5 pt-4" id="requests">
            <AppRequests requests={requests.data.requests} />
          </Tabs.Panel>
        ) : null}
      </Tabs>
    </SettingsPage>
  );
}

// --- the store front -----------------------------------------------------------------------

function StoreFront({
  apps,
  q,
  setQ,
}: {
  apps: readonly AppEntry[];
  q: string;
  setQ: (q: string) => void;
}) {
  const t = useT();
  const found = useMemo(() => matchApps(apps, q, (a) => a.description), [apps, q]);
  const attention = apps.filter((a) => a.status === "attention");
  return (
    <>
      <SearchField aria-label={t(k("search"))} value={q} onChange={setQ}>
        <SearchField.Group>
          <SearchField.SearchIcon />
          <SearchField.Input placeholder={t(k("search"))} />
          <SearchField.ClearButton />
        </SearchField.Group>
      </SearchField>
      {q.trim() ? (
        found.length === 0 ? (
          <EmptyState title={t(k("noMatch"))} why={t(k("noMatchWhy"))} />
        ) : (
          <AppGrid apps={found} label={t(k("results"))} />
        )
      ) : (
        <>
          {attention.length > 0 ? (
            <section aria-label={t(k("attentionTitle"))} className="space-y-3">
              <h2 className="type-h4">{t(k("attentionTitle"))}</h2>
              <AppGrid apps={attention} label={t(k("attentionTitle"))} />
            </section>
          ) : null}
          <section aria-label={t(k("categoriesTitle"))} className="space-y-3">
            <h2 className="type-h4">{t(k("categoriesTitle"))}</h2>
            <ul className="grid gap-3 sm:grid-cols-2">
              {shelves(apps).map((s) => {
                const I = CATEGORY_ICON[s.category];
                const name = t(k(`category.${s.category}`));
                return (
                  <li key={s.category}>
                    <Card className="h-full p-0">
                      <Link
                        aria-label={t(k("openCategory"), { name })}
                        className="flex h-full w-full items-start gap-3 rounded-inherit p-4 text-start outline-none focus-visible:ring-2 focus-visible:ring-focus"
                        to={`?category=${s.category}`}
                      >
                        <I aria-hidden className="mt-0.5 size-5 shrink-0 text-muted" />
                        <span className="min-w-0 space-y-1">
                          <span className="block font-semibold">{name}</span>
                          <span className="type-small block text-muted">
                            {t(k("appCount"), { count: s.apps.length })}
                            {s.inUse > 0 ? ` · ${t(k("inUseCount"), { count: s.inUse })}` : ""}
                          </span>
                          <span className="type-small block text-muted">
                            {s.apps.map((a) => a.name).join(", ")}
                          </span>
                        </span>
                      </Link>
                    </Card>
                  </li>
                );
              })}
            </ul>
          </section>
        </>
      )}
    </>
  );
}

// --- a category ----------------------------------------------------------------------------

function CategoryView({ apps, category }: { apps: readonly AppEntry[]; category: AppCategory }) {
  const t = useT();
  const list = apps.filter((a) => a.category === category);
  const name = t(k(`category.${category}`));
  return (
    <section aria-label={name} className="space-y-4">
      <p className="type-small">
        <Link
          className="inline-flex items-center gap-1 text-link underline-offset-4 hover:underline"
          to="?"
        >
          <ArrowLeft aria-hidden className="size-3.5 rtl:-scale-x-100" /> {t(k("allApps"))}
        </Link>
      </p>
      <h2 className="type-h3">{name}</h2>
      <p className="type-small text-muted">{t(k(`categoryLead.${category}`))}</p>
      {list.length === 0 ? (
        <EmptyState title={t(k("categoryEmpty"))} why={t(k("categoryEmptyWhy"))} />
      ) : (
        <AppGrid apps={list} label={name} />
      )}
    </section>
  );
}

// --- your apps -----------------------------------------------------------------------------

function YourApps({ apps }: { apps: readonly AppEntry[] }) {
  const t = useT();
  const mine = yourApps(apps);
  return (
    <>
      <SettingsCard flush helper={t(k("yoursHelper"))} title={t(k("yoursTitle"))}>
        {mine.length === 0 ? (
          <EmptyState
            action={
              <Link className="type-small text-link underline-offset-4 hover:underline" to="?">
                {t(k("browse"))}
              </Link>
            }
            className="py-6"
            title={t(k("yoursEmpty"))}
            why={t(k("yoursEmptyWhy"))}
          />
        ) : (
          <ul aria-label={t(k("yoursTitle"))} className="divide-y divide-separator">
            {mine.map((a) => (
              <li key={a.id} className="flex items-start justify-between gap-3 px-4 py-3">
                <span className="min-w-0">
                  <span className="block truncate font-medium">{a.name}</span>
                  <span className="type-small block text-muted">
                    {t(k(`category.${a.category}`))}
                  </span>
                  {a.reason ? (
                    <span className="type-small block text-warning">{a.reason}</span>
                  ) : null}
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <AppStatusChip status={a.status} />
                  <Link
                    aria-label={t(k("manageName"), { name: a.name })}
                    className={buttonLinkClass}
                    to={appHref(a)}
                  >
                    {t(k("manage"))}
                  </Link>
                </span>
              </li>
            ))}
          </ul>
        )}
      </SettingsCard>
      <OutsideApps />
    </>
  );
}

const buttonLinkClass =
  "type-small inline-flex min-h-8 items-center rounded-control px-2 text-link underline-offset-4 hover:underline";

// --- one app's page ------------------------------------------------------------------------

/**
 * "What it provides": the capabilities this app gives the academy, and the other apps that give
 * the same one. Each app's card is built from its own capabilities, so no two pages read alike.
 */
export function AppProvides({ app, apps }: { app: AppEntry; apps: readonly AppEntry[] }) {
  const t = useT();
  const rows = capabilityProviders(app, apps);
  if (rows.length === 0) return null;
  return (
    <SettingsCard helper={t(k("providesHelper"), { name: app.name })} title={t(k("providesTitle"))}>
      <ul className="space-y-4">
        {rows.map(({ capability, others }) => (
          <li key={capability} className="space-y-1">
            <p className="flex flex-wrap items-center gap-2 font-medium">
              {t(k(`capability.${capability}`))}
              {capabilityUnlocked(capability, apps) ? (
                <StatusChip icon={CircleCheck} label={t(k("unlocked"))} tone="success" />
              ) : (
                <StatusChip icon={CircleXmark} label={t(k("locked"))} tone="default" />
              )}
            </p>
            {others.length === 0 ? (
              <p className="type-small text-muted">{t(k("onlyProvider"), { name: app.name })}</p>
            ) : (
              <p className="type-small text-muted">
                {t(k("alsoProvidedBy"))}{" "}
                {others.map((o, i) => (
                  <span key={o.id}>
                    {i > 0 ? ", " : ""}
                    {o.status === "soon" ? (
                      `${o.name} (${t("console.settings.connectors.status.soon")})`
                    ) : (
                      <Link
                        className="text-link underline-offset-4 hover:underline"
                        to={appHref(o)}
                      >
                        {o.name}
                      </Link>
                    )}
                  </span>
                ))}
              </p>
            )}
          </li>
        ))}
      </ul>
      {isInstalled(app) ? null : (
        <p className="type-small mt-3 text-muted">{t(k("notConnectedYet"), { name: app.name })}</p>
      )}
    </SettingsCard>
  );
}

// --- outside apps: access they hold --------------------------------------------------------

const GRANT_LOOK: Record<GrantState, { tone: StatusTone; icon: Icon }> = {
  active: { tone: "success", icon: CircleCheck },
  expiring: { tone: "warning", icon: Clock },
  expired: { tone: "default", icon: CircleXmark },
};

function scopeLabel(t: ReturnType<typeof useT>, scope: string): string {
  return knownScope(scope) ? t(k(`scope.${scope}`)) : t(k("scope.unknown"), { scope });
}

function scopeList(t: ReturnType<typeof useT>, scopes: readonly string[]) {
  return (
    <ul className="list-disc space-y-1 ps-4">
      {scopes.map((s) => (
        <li key={s}>
          <span className="font-medium">
            {t(k(scopeAccess(s) === "read" ? "consent.read" : "consent.write"))}
          </span>
          {": "}
          {scopeLabel(t, s)}
        </li>
      ))}
    </ul>
  );
}

function OutsideApps() {
  const t = useT();
  const grants = useConnectorGrants();
  const revoke = useRevokeConnectorGrant();
  const runner = useActionRunner();
  const [now] = useState(() => Date.now());
  const title = t(k("outsideTitle"));

  const defs: ActionDef<ConnectorGrant>[] = [
    {
      id: "revoke-outside-app",
      label: t(k("revoke")),
      needs: "one",
      cost: "people",
      tone: "danger",
      subject: ([g]) => g?.clientName ?? "",
      confirm: ([g]) => ({
        title: t(k("revokeTitle"), { name: g?.clientName ?? "" }),
        body: (
          <div className="space-y-2">
            <p>{t(k("revokeBody"), { name: g?.clientName ?? "" })}</p>
            {g ? scopeList(t, g.scopes) : null}
          </div>
        ),
        confirmLabel: t(k("revoke")),
        tone: "danger",
      }),
      run: async ([g]) => {
        if (g) await revoke.mutateAsync(g.id);
      },
      done: ([g]) => t(k("revoked"), { name: g?.clientName ?? "" }),
    },
  ];

  // Whoever may not see outside access sees no section, not an error.
  if (grants.isError && isApiError(grants.error) && grants.error.code === "permission_denied")
    return null;

  let body;
  if (grants.isPending) body = <RowsSkeleton label={title} rows={2} />;
  else if (grants.isError)
    body = (
      <div className="p-4">
        <ErrorNote error={grants.error} onRetry={() => void grants.refetch()} />
      </div>
    );
  else if (grants.data.grants.length === 0)
    body = (
      <EmptyState className="py-6" title={t(k("outsideEmpty"))} why={t(k("outsideEmptyWhy"))} />
    );
  else
    body = (
      <ul aria-label={title} className="divide-y divide-separator">
        {sortGrants(grants.data.grants, now).map((g) => {
          const state = grantState(g, now);
          const look = GRANT_LOOK[state];
          const placed = placeActions(defs, "record", [g]);
          return (
            <li key={g.id} className="flex items-start justify-between gap-3 px-4 py-3">
              <span className="min-w-0 space-y-1">
                <span className="block truncate font-medium">{g.clientName}</span>
                <span className="type-small block text-muted">
                  {g.scopes.map((s) => scopeLabel(t, s)).join(" · ")}
                </span>
                <span className="type-caption block text-muted">
                  {state === "expired" ? t(k("grant.ended")) : t(k("grant.ends"))}{" "}
                  <time dateTime={g.expiresAt}>{formatWhen(g.expiresAt)}</time>
                  {" · "}
                  {g.lastUsedAt ? (
                    <>
                      {t(k("grant.lastUsed"))}{" "}
                      <time dateTime={g.lastUsedAt}>{formatWhen(g.lastUsedAt)}</time>
                    </>
                  ) : (
                    t(k("grant.neverUsed"))
                  )}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-2">
                <StatusChip
                  icon={look.icon}
                  label={t(k(`grant.state.${state}`))}
                  tone={look.tone}
                />
                {state !== "expired" && placed[0] ? (
                  <ActionButton
                    aria-label={t(k("revokeName"), { name: g.clientName })}
                    placed={placed[0]}
                    records={[g]}
                    runner={runner}
                    size="sm"
                    spot="record"
                  />
                ) : null}
              </span>
            </li>
          );
        })}
      </ul>
    );

  return (
    <SettingsCard flush helper={t(k("outsideHelper"))} title={title}>
      {body}
      {runner.host}
    </SettingsCard>
  );
}

// --- outside-app approval (consent) --------------------------------------------------------

/**
 * An outside app asks for access (`?client=&name=`). The scopes, the expiry and whether a grant
 * exists are the server's answer; the person chooses what to allow (only read starts on), then a
 * dialog names exactly what the app may read and change before the grant is made. Its token is
 * shown once. Paying is never offered.
 */
function ConsentReview({
  client,
  name,
  onClose,
}: {
  client: string;
  name: string | undefined;
  onClose: () => void;
}) {
  const t = useT();
  const tn = useTn();
  const consent = useConnectorConsent(client, name);
  const create = useCreateConnectorGrant();
  const runner = useActionRunner();
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const c = consent.data;
  const who = c?.clientName ?? name ?? client;

  if (consent.isPending)
    return <RowsSkeleton label={t(k("consent.title"), { name: who })} rows={2} />;
  if (consent.isError || !c)
    return (
      <Notice
        kind="danger"
        title={t(k("consent.unavailable"))}
        actions={
          <Button size="sm" variant="secondary" onPress={onClose}>
            {t(k("consent.cancel"))}
          </Button>
        }
      >
        {t(k("consent.unavailableWhy"))}
      </Notice>
    );

  if (token)
    return (
      <SettingsCard
        helper={t(k("consent.tokenBody"), { name: who })}
        title={t(k("consent.tokenTitle"), { name: who })}
      >
        <div className="space-y-3">
          <CopyValue label={t(k("consent.tokenLabel"))} value={token} />
          <Button size="sm" variant="primary" onPress={onClose}>
            {t(k("consent.done"))}
          </Button>
        </div>
      </SettingsCard>
    );

  const effective = picked ?? new Set(defaultScopes(c.scopes));
  const scopes = chosenScopes(c.scopes, effective);
  const defs: ActionDef<never>[] = [
    {
      id: "allow-outside-app",
      label: t(k("consent.allow")),
      needs: "nothing",
      cost: "people",
      subject: () => who,
      notNow: () => (scopes.length === 0 ? t(k("consent.chooseOne")) : null),
      confirm: () => ({
        title: t(k("consent.confirmTitle"), { name: who }),
        body: (
          <div className="space-y-2">
            <p>{tn(k("consent.confirmBody"), { name: who })}</p>
            {scopeList(t, scopes)}
            <p>{tn(k("consent.neverPay"))}</p>
          </div>
        ),
        confirmLabel: t(k("consent.allow")),
      }),
      run: async () => {
        const r = await create.mutateAsync({
          clientId: c.clientId,
          clientName: c.clientName,
          scopes: scopes as never,
        });
        setToken(r.token);
      },
      done: () => t(k("consent.allowed"), { name: who }),
    },
  ];
  const placed = placeActions(defs, "page")[0];

  return (
    <SettingsCard
      helper={tn(k("consent.intro"), { name: who })}
      title={t(k("consent.title"), { name: who })}
    >
      <div className="space-y-4">
        <fieldset className="space-y-3">
          <legend className="type-small font-semibold">{t(k("consent.scopesLabel"))}</legend>
          {c.scopes.map((s) => (
            <Switch
              key={s}
              isSelected={effective.has(s)}
              onChange={(on) => {
                const next = new Set(effective);
                if (on) next.add(s);
                else next.delete(s);
                setPicked(next);
              }}
            >
              <Switch.Content>
                <Switch.Control>
                  <Switch.Thumb />
                </Switch.Control>
                <Label>
                  <span className="font-medium">
                    {t(k(scopeAccess(s) === "read" ? "consent.read" : "consent.write"))}
                  </span>
                  {": "}
                  {scopeLabel(t, s)}
                </Label>
              </Switch.Content>
            </Switch>
          ))}
        </fieldset>
        <p className="type-small font-semibold">{tn(k("consent.neverPay"))}</p>
        <p className="type-small text-muted">
          {tn(k("consent.expiry"), { days: c.expiresInDays })}
        </p>
        {c.connected ? (
          <p className="type-small text-muted" role="status">
            {t(k("consent.replaces"), { name: who })}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {placed ? (
            <ActionButton placed={placed} runner={runner} size="sm" spot="page" variant="primary" />
          ) : null}
          <Button size="sm" variant="tertiary" onPress={onClose}>
            {t(k("consent.cancel"))}
          </Button>
        </div>
      </div>
      {runner.host}
    </SettingsCard>
  );
}
