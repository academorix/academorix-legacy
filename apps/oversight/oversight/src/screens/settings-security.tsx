import type { OversightSession, SecurityEvent } from "@academorix/oversight-api";
import { useMembers } from "@academorix/oversight-api/react";
import { Display, Lock, Smartphone } from "@gravity-ui/icons";
import { useMemo } from "react";

import { QueryState } from "@/components/kit/kit";
import { EmptyState } from "@/components/kit-console/empty-state";
import { LoadMoreFoot, PageSizePicker } from "@/components/kit-console/load-more-foot";
import { useCursorList } from "@/components/kit-console/use-cursor-list";
import { Notice } from "@/components/notice/notice";
import { Block, SettingsPage, StateChip, useRoleName } from "@/components/settings/parts";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { countsOf, groupByDay, markOf, whoOf } from "@/functions/security-log.function";

/*
 * Settings: the security log (spec 7.8, identity `GET /authority/security-events`). Sign-ins and their
 * refusals, single sign-on and SCIM changes and tests, passkeys, sessions ended, step-ups, policy and member
 * changes, newest first, a page at a time. Only an administrator of the authority reads it: anyone else
 * sees "Not available". A line is ids, actions and words: who (an official, never a child), what, when
 * and the device it was done from by its label (browser and system). Never an address, a name of a child
 * or a value.
 */

const TABLE = "security-log";

const KIND = { desktop: Display, phone: Smartphone, tablet: Smartphone } as const;

function useWhoText(session: OversightSession) {
  const { t, text } = useI18n();
  const roleName = useRoleName();
  // The names come from the first hundred members when this official may read the list; otherwise the role word.
  const members = useMembers({ limit: 100 });
  const people = useMemo(
    () => new Map((members.data?.items ?? []).map((o) => [o.official.id, o])),
    [members.data],
  );
  return (actor: SecurityEvent["actor"]): string => {
    const who = whoOf(actor, session.official.id);
    if (who.kind === "system") return t("oversight.security.who.system");
    if (who.kind === "you") return t("oversight.security.who.you");
    const known = people.get(who.id);
    if (known) return text(known.official.name);
    return who.role ? roleName(who.role) : t("oversight.security.who.official");
  };
}

function Line({ event, who }: { event: SecurityEvent; who: string }) {
  const { t, td } = useI18n();
  const { n, time } = useFmt();
  const mark = markOf(event.action);
  const Glyph = event.device ? KIND[event.device.kind] : null;
  const counts = countsOf(event.counts)
    .map((c) => td(`oversight.security.count.${c.key}`, "", { n: n(c.n), count: c.n }))
    .filter((s) => s !== "");
  return (
    <li className="flex flex-wrap items-start gap-x-3 gap-y-1 border-b border-separator py-2.5 last:border-b-0">
      <span className="w-14 shrink-0 pt-0.5 text-sm text-muted tabular-nums">{time(event.at)}</span>
      <span className="min-w-0 flex-1 space-y-0.5">
        <span className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-medium">{t(`oversight.security.action.${event.action}`)}</span>
          {mark === "problem" ? (
            <StateChip label={t("oversight.security.mark.problem")} tone="problem" />
          ) : null}
          {mark === "ended" ? (
            <StateChip label={t("oversight.security.mark.ended")} tone="waiting" />
          ) : null}
        </span>
        <span className="block text-xs text-muted">
          {t("oversight.security.by", { who })}
          {event.reason ? ` · ${t(`oversight.security.reason.${event.reason}`)}` : ""}
          {counts.length > 0 ? ` · ${counts.join(", ")}` : ""}
        </span>
        {event.device && Glyph ? (
          <span className="flex items-center gap-1.5 text-xs text-muted">
            <Glyph aria-hidden className="size-3.5 shrink-0" />
            {event.device.browser === "Unknown" && event.device.os === "Unknown"
              ? t("oversight.auth.devices.unknown")
              : t("oversight.auth.devices.on", {
                  browser: event.device.browser,
                  system: event.device.os,
                })}
          </span>
        ) : null}
      </span>
    </li>
  );
}

function Log({ session }: { session: OversightSession }) {
  const { t } = useI18n();
  const { n, longDate } = useFmt();
  const whoText = useWhoText(session);
  const { state, paging } = useCursorList(
    "session",
    "listSecurityEvents",
    {},
    { tableId: TABLE, getId: (e) => e.id, defaultPageSize: 50 },
  );
  return (
    <Block
      aside={
        paging.total !== undefined ? (
          <span className="text-sm text-muted">{n(paging.total)}</span>
        ) : null
      }
      title={t("oversight.security.events")}
    >
      <QueryState query={state} rows={8}>
        {(events) =>
          events.length === 0 ? (
            <EmptyState
              icon={<Lock aria-hidden className="size-5" />}
              title={t("oversight.security.empty.title")}
              why={t("oversight.security.empty.why")}
            />
          ) : (
            <div className="space-y-4">
              {groupByDay(events).map((g) => (
                <section key={g.day} aria-label={longDate(g.day)}>
                  <h4 className="text-xs font-semibold text-muted">{longDate(g.day)}</h4>
                  <ul>
                    {g.items.map((e) => (
                      <Line key={e.id} event={e} who={whoText(e.actor)} />
                    ))}
                  </ul>
                </section>
              ))}
              <LoadMoreFoot
                bare
                extra={<PageSizePicker paging={paging} />}
                loadLabel={t("oversight.security.older")}
                paging={paging}
                summary={t("oversight.security.foot", {
                  shown: n(paging.loaded),
                  total: n(paging.total ?? paging.loaded),
                })}
              />
            </div>
          )
        }
      </QueryState>
    </Block>
  );
}

export function SecuritySection({ session }: { session: OversightSession }) {
  const { t, text } = useI18n();
  return (
    <SettingsPage
      wide
      description={t("oversight.security.description", { authority: text(session.authority.name) })}
      title={t("oversight.settings.nav.security")}
    >
      {session.can.administrator ? (
        <>
          <Notice title={t("oversight.security.readOnly.title")}>
            {t("oversight.security.readOnly.body")}
          </Notice>
          <Log session={session} />
        </>
      ) : (
        <EmptyState
          icon={<Lock aria-hidden className="size-5" />}
          title={t("oversight.kit.error.not_available.title")}
          why={t("oversight.security.adminOnly")}
        />
      )}
    </SettingsPage>
  );
}
