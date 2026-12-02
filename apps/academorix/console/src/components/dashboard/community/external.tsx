import type {
  CommunityExternalPublication,
  CommunityExternalState,
  CommunityPostView,
} from "@academorix/api";
import {
  useCommunityExternalCheck,
  useFlag,
  useCommunityExternalPublications,
  useCommunityExternalStatus,
  usePublishPostExternal,
} from "@academorix/api/react";
import { COMMUNITY_EXTERNAL_MODES, type CommunityExternalMode } from "@academorix/domain";
import { Checkbox, Description, Label, Radio, RadioGroup } from "@heroui/react";
import { useState } from "react";
import { Link } from "react-router";

import {
  AttentionChip,
  EligibilityChip,
  ErrorState,
  LifecycleChip,
  errorSentence,
  notify,
} from "@/components/platform";
import { useT, useTn } from "@/components/i18n/i18n";

import { DrawerSection, OverlayForm, OverlaySheet, ResourceDrawer } from "../drawer";
import { formatDate, formatDateTime } from "../format";
import { SettingsCard } from "../settings/kit";
import { RowsSkeleton } from "../ui";

/*
 * Sharing one post to the academy's own public social channels through Buffer (spec 055,
 * decisions.md CD-22). Shown only when `communityHome.externalPublishing` says the caller may.
 * The server decides whether this post can go out and lists every reason it can't (consent,
 * review, who wrote it); this sheet shows that answer and never recomputes it. Only the text is
 * sent: photos and clips stay inside the academy.
 */

function StateChip({ state }: { state: CommunityExternalState }) {
  const t = useT();
  const label = t.dynamic(`console.community.external.state.${state}`, state);
  if (state === "consent_withdrawn" || state === "take_down")
    return <AttentionChip label={label} status="action_required" />;
  // Buffer never answered: someone has to look in Buffer.
  if (state === "unconfirmed") return <AttentionChip label={label} status="review" />;
  if (state === "failed") return <LifecycleChip label={label} status="failed" />;
  if (state === "sending") return <LifecycleChip label={label} status="processing" />;
  return <LifecycleChip label={label} status="published" />;
}

function PublicationList({ items }: { items: readonly CommunityExternalPublication[] }) {
  const t = useT();
  return (
    <ul className="divide-y divide-separator rounded-surface border border-separator">
      {items.map((p) => (
        <li key={p.id} className="space-y-1 px-3 py-2">
          <div className="flex items-start gap-3">
            <span className="type-small min-w-0 flex-1">
              {t("console.community.external.by", {
                channel: p.channelName || p.channelService,
                mode: t.dynamic(`console.community.external.modeShort.${p.mode}`, p.mode),
                name: p.publishedByName,
                date: formatDateTime(p.createdAt),
              })}
            </span>
            <StateChip state={p.state} />
          </div>
          {p.state === "consent_withdrawn" ? (
            <p className="type-small" role="alert">
              {t("console.community.external.withdrawn")}
            </p>
          ) : p.state === "take_down" ? (
            <p className="type-small" role="alert">
              {t("console.community.external.takeDown")}
            </p>
          ) : p.state === "unconfirmed" ? (
            <p className="type-small" role="alert">
              {t("console.community.external.unconfirmed")}
            </p>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

export function ExternalShareSheet({
  post,
  onClose,
}: {
  post: CommunityPostView | null;
  onClose: () => void;
}) {
  const t = useT();
  return (
    <OverlaySheet
      ariaLabel={t("console.community.external.title")}
      isOpen={post !== null}
      size="md"
      onOpenChange={(o) => !o && onClose()}
    >
      {post ? <ExternalShareBody post={post} onClose={onClose} /> : null}
    </OverlaySheet>
  );
}

function ExternalShareBody({ post, onClose }: { post: CommunityPostView; onClose: () => void }) {
  const t = useT();
  const tn = useTn();
  const status = useCommunityExternalStatus();
  const check = useCommunityExternalCheck(post.id);
  const publish = usePublishPostExternal();
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [mode, setMode] = useState<CommunityExternalMode>("draft");
  const [shown, setShown] = useState(false);
  // The sender's own confirmation, asked for every send: the text names nobody who isn't tagged.
  const [textConfirmed, setTextConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = "community-external";

  const allowed = check.data?.allowed === true;
  const channels = status.data?.channels ?? [];
  // A channel this post already went to (and still stands there) can't take it twice.
  const taken = new Set(
    (check.data?.publications ?? [])
      .filter((p) => p.state === "sent" || p.state === "sending")
      .map((p) => p.channelId),
  );
  // Buffer never answered for these: it may be there already. Sending again is the sender's
  // choice, after looking in Buffer, and the server is told so (`resend`).
  const unconfirmed = new Set(
    (check.data?.publications ?? [])
      .filter((p) => p.state === "unconfirmed")
      .map((p) => p.channelId),
  );
  const toggle = (channelId: string) =>
    setChosen((cur) => {
      const next = new Set(cur);
      if (next.has(channelId)) next.delete(channelId);
      else next.add(channelId);
      return next;
    });

  return (
    <ResourceDrawer
      primary={
        allowed
          ? {
              label: t("console.community.external.submit"),
              form: id,
              isPending: publish.isPending,
            }
          : undefined
      }
      subtitle={t("console.community.external.intro")}
      title={t("console.community.external.title")}
    >
      {check.isError ? (
        <ErrorState error={check.error} onRetry={() => void check.refetch()} />
      ) : !check.data || status.isPending ? (
        <RowsSkeleton label={t("console.community.external.loading")} rows={4} />
      ) : (
        <OverlayForm
          id={id}
          isDirty={chosen.size > 0 && !publish.isPending}
          onSubmit={async () => {
            setShown(true);
            if (!allowed || chosen.size === 0 || !textConfirmed) return;
            setError(null);
            try {
              await publish.mutateAsync({
                postId: post.id,
                channelIds: [...chosen],
                mode,
                textConfirmed,
                ...([...chosen].some((memberId) => unconfirmed.has(memberId))
                  ? { resend: true }
                  : {}),
              });
              notify.success(t("console.community.external.done"));
              setChosen(new Set());
              onClose();
            } catch (e) {
              const msg = errorSentence(e);
              setError(msg);
              notify.danger(msg);
            }
          }}
        >
          <div className="space-y-5">
            {!allowed ? (
              <DrawerSection title={t("console.community.external.blocked")}>
                <ul className="list-disc space-y-1 ps-5" role="alert">
                  {check.data.reasons.map((r) => (
                    <li key={r.code}>{r.message}</li>
                  ))}
                </ul>
              </DrawerSection>
            ) : (
              <>
                <DrawerSection title={t("console.community.external.preview")}>
                  <p className="rounded-surface border border-separator bg-surface px-3 py-2 whitespace-pre-wrap [overflow-wrap:anywhere]">
                    <bdi>{post.body}</bdi>
                  </p>
                  <p className="type-small text-muted">
                    {t("console.community.external.textOnly")}
                  </p>
                  <Checkbox isSelected={textConfirmed} onChange={setTextConfirmed}>
                    <Checkbox.Content>
                      <Checkbox.Control>
                        <Checkbox.Indicator />
                      </Checkbox.Control>
                      <Label>{tn("console.community.external.textConfirm")}</Label>
                      <Description>{t("console.community.external.textConfirm.help")}</Description>
                    </Checkbox.Content>
                  </Checkbox>
                  {shown && !textConfirmed ? (
                    <p className="type-small text-danger" role="alert">
                      {t("console.community.external.textConfirm.required")}
                    </p>
                  ) : null}
                </DrawerSection>
                <DrawerSection title={t("console.community.external.channels")}>
                  {status.data?.problem ? (
                    <p className="type-small text-danger" role="alert">
                      {status.data.problem}
                    </p>
                  ) : channels.length === 0 ? (
                    <p className="type-small text-muted">
                      {t("console.community.external.channels.none")}
                    </p>
                  ) : (
                    <ul className="divide-y divide-separator rounded-surface border border-separator">
                      {channels.map((c) => {
                        const sent = taken.has(c.id);
                        return (
                          <li key={c.id} className="px-3 py-2">
                            <Checkbox
                              isDisabled={!c.usable || sent}
                              isSelected={chosen.has(c.id)}
                              onChange={() => toggle(c.id)}
                            >
                              <Checkbox.Content>
                                <Checkbox.Control>
                                  <Checkbox.Indicator />
                                </Checkbox.Control>
                                <Label>
                                  <bdi>{c.name || c.service}</bdi>
                                </Label>
                                <Description>
                                  {sent
                                    ? t("console.community.external.channels.sent")
                                    : unconfirmed.has(c.id)
                                      ? t("console.community.external.channels.unconfirmed")
                                      : !c.usable
                                        ? t("console.community.external.channels.unusable")
                                        : c.service}
                                </Description>
                              </Checkbox.Content>
                            </Checkbox>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  {shown && chosen.size === 0 ? (
                    <p className="type-small text-danger" role="alert">
                      {t("console.community.external.chooseChannel")}
                    </p>
                  ) : null}
                </DrawerSection>
                <RadioGroup value={mode} onChange={(v) => setMode(v as CommunityExternalMode)}>
                  <Label>{t("console.community.external.mode")}</Label>
                  {COMMUNITY_EXTERNAL_MODES.map((m) => (
                    <Radio key={m} value={m}>
                      <Radio.Content>
                        <Radio.Control>
                          <Radio.Indicator />
                        </Radio.Control>
                        <Label>{t.dynamic(`console.community.external.mode.${m}`, m)}</Label>
                        <Description>
                          {t.dynamic(`console.community.external.mode.${m}.help`, m)}
                        </Description>
                      </Radio.Content>
                    </Radio>
                  ))}
                </RadioGroup>
              </>
            )}
            {check.data.publications.length > 0 ? (
              <DrawerSection title={t("console.community.external.history")}>
                <PublicationList items={check.data.publications} />
              </DrawerSection>
            ) : null}
            {error ? (
              <p className="type-small text-danger" role="alert">
                {error}
              </p>
            ) : null}
          </div>
        </OverlayForm>
      )}
    </ResourceDrawer>
  );
}

/*
 * The settings card (Settings → Privacy, beside the community's own rows): whether sharing to
 * social channels is on, whether the academy's Buffer token is stored, which channels Buffer
 * reaches, and what was shared lately. The switch and the write-only token field are the two
 * registry rows under it; this card links to each. The token's value is never shown: the server
 * never returns it.
 */
export function CommunityExternalCard() {
  const t = useT();
  const q = useCommunityExternalStatus();
  const recent = useCommunityExternalPublications(q.data !== undefined);
  // Hidden while the platform has not opened outside publishing (decision CD-22, the server's
  // answer), while the community is off, and from anyone the server doesn't answer.
  const available = useFlag("community.externalPublishing.available");
  if (!available || !q.data) return null;
  const s = q.data;
  const rows: { id: string; label: string; ok: boolean; detail: string | null; fix: string }[] = [
    {
      id: "enabled",
      label: t("console.community.external.card.enabled"),
      ok: s.enabled,
      detail: null,
      fix: "/settings/privacy#setting-community.externalPublishing",
    },
    {
      id: "connected",
      label: t("console.community.external.card.connected"),
      ok: s.connected,
      detail:
        s.connected && s.connectedAt
          ? t("console.community.external.card.connectedOn", { date: formatDate(s.connectedAt) })
          : t("console.community.external.card.howto"),
      fix: "/settings/privacy#setting-community.externalPublishing.buffer.token",
    },
  ];
  const usable = s.channels.filter((c) => c.usable).length;
  return (
    <SettingsCard
      flush
      helper={t("console.community.external.card.helper")}
      title={t("console.community.external.card.title")}
    >
      <ul
        aria-label={t("console.community.external.card.title")}
        className="divide-y divide-separator"
      >
        {rows.map((r) => (
          <li key={r.id} className="flex items-center gap-3 px-4 py-3 sm:px-5">
            <span className="min-w-0 flex-1">
              <span className="type-body block">{r.label}</span>
              {r.detail ? <span className="type-small block text-muted">{r.detail}</span> : null}
              {!r.ok ? (
                <Link className="type-small text-link underline" to={r.fix}>
                  {t.dynamic(`console.community.external.card.${r.id}.fix`, r.label)}
                </Link>
              ) : null}
            </span>
            <EligibilityChip
              label={
                r.ok
                  ? t("console.community.readiness.done")
                  : t("console.community.readiness.missing")
              }
              status={r.ok ? "eligible" : "ineligible"}
            />
          </li>
        ))}
        {s.enabled && s.connected ? (
          <li className="flex items-center gap-3 px-4 py-3 sm:px-5">
            <span className="min-w-0 flex-1">
              <span className="type-body block">
                {t("console.community.external.card.channels")}
              </span>
              <span className="type-small block text-muted" role={s.problem ? "alert" : undefined}>
                {s.problem ??
                  (s.channels.length
                    ? s.channels.map((c) => c.name || c.service).join(", ")
                    : t("console.community.external.channels.none"))}
              </span>
            </span>
            <EligibilityChip
              label={t("console.community.external.card.channels.count", { count: usable })}
              status={usable > 0 ? "eligible" : "ineligible"}
            />
          </li>
        ) : null}
      </ul>
      {recent.data ? (
        <div className="space-y-2 border-t border-separator px-4 py-3 sm:px-5">
          <h3 className="type-label text-muted">{t("console.community.external.card.recent")}</h3>
          {recent.data.length ? (
            <PublicationList items={recent.data.slice(0, 5)} />
          ) : (
            <p className="type-small text-muted">
              {t("console.community.external.card.recent.empty")}
            </p>
          )}
        </div>
      ) : null}
    </SettingsCard>
  );
}
