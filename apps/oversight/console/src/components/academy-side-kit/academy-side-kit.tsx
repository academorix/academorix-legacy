import type {
  AcademyLine,
  AcademyPersonRef,
  AcademySidePage,
  AcademySideSession,
} from "@academorix/oversight-api";
import { useAcademySide, useAcademyViewers } from "@academorix/oversight-api/react";
import { Check, CircleCheck, Clock, TriangleExclamation } from "@gravity-ui/icons";
import { Chip, Tabs } from "@heroui/react";
import { Suspense, useCallback, useEffect, type ReactNode } from "react";
import { Outlet, useLocation, useOutletContext } from "react-router";

import {
  EnvironmentChip,
  EnvironmentStrip,
} from "@/components/environment-strip/environment-strip";
import { Loading, LoadError, OrgTile, PersonAvatar } from "@/components/kit/kit";
import { StatusChip } from "@/components/kit-console/status-chip";
import { Notice } from "@/components/notice/notice";
import { OfflineStrip, useOfflineBanner } from "@/components/offline-strip/offline-strip";
import { Picker } from "@/components/picker/picker";
import { PortalSessionNotice, PortalSignOut } from "@/components/portal-sign-in/portal-sign-in";
import { PoweredBy } from "@/components/powered-by/powered-by";
import { LanguageMenu, ThemeToggle } from "@/components/preferences/preferences";
import { useMode } from "@/components/brand/brand";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { NO_TAB } from "@/functions/no-tab.function";
import { notify } from "@/components/notify/notify";
import { useTextRef } from "@/functions/text-ref.function";

/*
 * The academy's side as sample pages (design canvas, boards AcRequirements, AcWhatWeShare,
 * AcInspectionVisit, AcFinding, AcRequest, AcBadge, AcLinkAccept). In the real product these are
 * the academy's own console, which the demo does not have: here they sit in one plain layout,
 * titled as a sample and signed in as a sample academy owner (or admin), chosen from the demo's
 * list. What the owner does here changes what the authority's officials see.
 */

const PAGES: readonly { page: AcademySidePage | "home" | "handshake"; to: string }[] = [
  { page: "home", to: "/academy-side" },
  { page: "requirements", to: "/academy-side/requirements" },
  { page: "share", to: "/academy-side/share" },
  { page: "visits", to: "/academy-side/visits" },
  { page: "handshake", to: "/academy-side/handshake" },
  { page: "findings", to: "/academy-side/findings" },
  { page: "requests", to: "/academy-side/requests" },
  { page: "links", to: "/academy-side/links" },
  { page: "badge", to: "/academy-side/badge" },
];

/** The words of an `AcademyLine`: the catalogue's sentence for its key, with its values. */
export function useAcademyLine() {
  const sentence = useTextRef();
  const { text, td } = useI18n();
  return useCallback(
    (line: AcademyLine | null | undefined) => {
      if (!line) return "";
      const extra: Record<string, string> = {};
      for (const [name, value] of Object.entries(line.names ?? {})) extra[name] = text(value);
      const standard = line.params?.standard;
      if (typeof standard === "string")
        extra.standard = td(`oversight.standard.${standard}`, standard);
      return sentence("oversight.academySide.line.", line, extra);
    },
    [sentence, text, td],
  );
}

export function useAcademySideContext() {
  return useOutletContext<AcademySideSession>();
}

/** A requirement, finding or request state: a shape and a word, never colour alone. */
export function SideState({
  tone,
  label,
}: {
  tone: "done" | "waiting" | "problem" | "quiet";
  label: string;
}) {
  return tone === "done" ? (
    <StatusChip icon={CircleCheck} label={label} tone="success" />
  ) : tone === "waiting" ? (
    <StatusChip icon={Clock} label={label} tone="warning" />
  ) : tone === "problem" ? (
    <StatusChip icon={TriangleExclamation} label={label} tone="danger" />
  ) : (
    <StatusChip icon={Check} label={label} tone="default" />
  );
}

/** An adult of the academy: their picture or initials, and their name. */
export function SidePerson({ person, detail }: { person: AcademyPersonRef; detail?: ReactNode }) {
  const { text } = useI18n();
  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      <PersonAvatar person={person} size="sm" />
      <span className="min-w-0 text-sm">
        <span className="font-medium">{text(person.name)}</span>
        {detail ? <span className="text-muted"> · {detail}</span> : null}
      </span>
    </span>
  );
}

function ViewerPicker() {
  const { t, text, td } = useI18n();
  const { available, viewers, signIn } = useAcademyViewers();
  if (!available || viewers.length === 0) return null;
  const current = viewers.find((v) => v.current);
  const id = (v: (typeof viewers)[number]) => `${v.academyId}:${v.role}`;
  return (
    <Picker
      className="w-full sm:w-80"
      label={t("oversight.academySide.signedInAs")}
      options={viewers.map((v) => ({
        id: id(v),
        label: t("oversight.academySide.viewer", {
          name: text(v.name),
          academy: text(v.academyName),
          role: td(`oversight.academySide.role.${v.role}`, v.role),
        }),
      }))}
      value={current ? id(current) : null}
      onChange={(value) => {
        const next = viewers.find((v) => id(v) === value);
        if (!next || next.current) return;
        signIn.mutate(
          { academyId: next.academyId, role: next.role },
          { onError: () => notify.error(t("oversight.state.error.title")) },
        );
      }}
    />
  );
}

export function AcademySideLayout() {
  const { t, text, td } = useI18n();
  const side = useAcademySide();
  const { preferMode } = useMode();
  const { pathname } = useLocation();
  const { n } = useFmt();
  const offline = useOfflineBanner() !== null;
  // The academy's console opens light unless the person chose a mode on this browser.
  useEffect(() => preferMode("light"), [preferMode]);
  useEffect(() => {
    document.title = t("oversight.academySide.title");
  }, [t]);
  useEffect(() => {
    if (pathname && !window.location.hash) window.scrollTo(0, 0);
  }, [pathname]);

  const data = side.data;
  return (
    <div className="flex min-h-screen flex-col bg-background">
      {/* One strip at a time: no connection takes the place of the sample strip (apps/academorix/help/src/internal/standards/ui.md). */}
      {offline ? <OfflineStrip /> : <EnvironmentStrip />}
      <header className="border-b border-separator bg-surface">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            {data ? (
              <OrgTile initials={text(data.academy.name).slice(0, 2).toUpperCase()} tone="brand" />
            ) : null}
            <div className="min-w-0 leading-tight">
              <p className="type-section-title wrap-break-word">
                {t("oversight.academySide.title")}
              </p>
              <p className="truncate text-sm text-muted">
                {data ? text(data.academy.name) : t("oversight.state.loading")}
              </p>
            </div>
          </div>
          <EnvironmentChip />
          {/* The sample owners to choose from are the demo's (`api.demo`); a portal session names its own. */}
          <ViewerPicker />
          <PortalSignOut />
          <div className="flex items-center gap-1">
            <ThemeToggle />
            <LanguageMenu />
          </div>
        </div>
        <Tabs
          className="mx-auto w-full max-w-6xl px-4 sm:px-6"
          selectedKey={
            PAGES.find(({ to }) =>
              to === "/academy-side" ? pathname.replace(/\/$/, "") === to : pathname.startsWith(to),
            )?.page ?? NO_TAB
          }
        >
          <Tabs.ListContainer className="max-w-full overflow-x-auto">
            <Tabs.List aria-label={t("oversight.academySide.nav")}>
              {PAGES.map(({ page, to }) => {
                const count =
                  data && page !== "home" && page !== "handshake" ? data.counts[page] : 0;
                return (
                  <Tabs.Tab key={page} href={to} id={page}>
                    {td(`oversight.academySide.nav.${page}`, "")}
                    {count > 0 ? (
                      <Chip className="ms-1.5" color="accent" size="sm" variant="primary">
                        <Chip.Label>
                          <span aria-hidden>{n(count)}</span>
                          <span className="sr-only">
                            {t("oversight.academySide.nav.open", { count })}
                          </span>
                        </Chip.Label>
                      </Chip>
                    ) : null}
                    <Tabs.Indicator />
                  </Tabs.Tab>
                );
              })}
            </Tabs.List>
          </Tabs.ListContainer>
        </Tabs>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        {data ? (
          <div className="space-y-5">
            <PortalSessionNotice />
            <Notice
              title={t("oversight.academySide.intro", { authority: data.authority.shortName })}
            />
            {/* Its own boundary: a page that is still loading must not hide the header, whose
                "Signed in as" picker would then lose its label for a moment. */}
            <Suspense fallback={<Loading rows={6} />}>
              <Outlet context={data} />
            </Suspense>
          </div>
        ) : side.isError ? (
          <LoadError error={side.error} onRetry={() => void side.refetch()} />
        ) : (
          <Loading rows={6} />
        )}
      </main>
      <footer className="border-t border-separator bg-surface">
        <div className="mx-auto flex w-full max-w-6xl justify-between px-4 py-3 sm:px-6">
          <PoweredBy />
        </div>
      </footer>
    </div>
  );
}
