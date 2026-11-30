import { CircleCheck, ClockArrowRotateLeft, FileText, Pencil } from "@gravity-ui/icons";
import { Button, Chip, Skeleton, toast } from "@heroui/react";
import { SITE_POLICY_SHOWN_IN, type SitePolicyRecordKind } from "@academorix/domain";
import { useState } from "react";

import { DetailDrawer } from "@/components/detail-drawer/detail-drawer";
import { PageInfo, Tag } from "@/components/website/controls";
import { LanguageChips } from "@/components/website/language-readiness";
import { PolicyEditorDrawer } from "@/components/website/policy-editor";
import { LoadFailed, NoWebsiteAccess } from "@/components/website/states";
import { useI18n } from "@/components/i18n/i18n";
import { usePoliciesLoad } from "@/functions/policies-data.function";
import { policyReadiness, type PolicyCard } from "@/functions/policies-view.function";
import { moment } from "@/functions/website-dates.function";
import { PageHeader } from "@/components/ui";

/*
 * Ops → Website → Policy templates (no board; the shape follows Starter templates and the Website
 * editor's Policies panel): the starting text for an academy's privacy, refund and terms pages.
 * One card per kind with its newest version, where it shows on an academy site and its versions;
 * "New version" opens the text for editing in English, Arabic and Russian. Publishing a version
 * changes what new academies start from and what an academy is asked to review; it never changes a
 * page an academy has already published.
 */

export function PoliciesScreen() {
  const load = usePoliciesLoad();
  const { t } = useI18n();
  const head = (
    <PageHeader
      description={t("ops.policies.description")}
      info={<PageInfo label={t("ops.policies.title")} text={t("ops.policies.about")} />}
      title={t("ops.policies.title")}
    />
  );
  if (load.status === "loading")
    return (
      <div className="space-y-4">
        {head}
        <div
          aria-busy="true"
          aria-label={t("ops.policies.reading")}
          className="grid gap-4 lg:grid-cols-3"
          role="status"
        >
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-60 w-full rounded-surface" />
          ))}
        </div>
      </div>
    );
  if (load.status === "forbidden")
    return (
      <div className="space-y-4">
        {head}
        <NoWebsiteAccess title={t("ops.policies.noAccessTitle")} />
      </div>
    );
  if (load.status === "error")
    return (
      <div className="space-y-4">
        {head}
        <LoadFailed error={load.error} title={t("ops.policies.errorTitle")} onRetry={load.retry} />
      </div>
    );
  return <PoliciesReady load={load} />;
}

function PoliciesReady({
  load,
}: {
  load: Extract<ReturnType<typeof usePoliciesLoad>, { status: "ready" }>;
}) {
  const { t } = useI18n();
  const [editing, setEditing] = useState<SitePolicyRecordKind | null>(null);
  const [versionsOf, setVersionsOf] = useState<PolicyCard | null>(null);
  const card = load.cards.find((c) => c.kind === editing) ?? null;
  return (
    <div className="space-y-4">
      <PageHeader
        description={t("ops.policies.description")}
        info={<PageInfo label={t("ops.policies.title")} text={t("ops.policies.about")} />}
        title={t("ops.policies.title")}
      />
      <ul aria-label={t("ops.policies.title")} className="grid gap-4 lg:grid-cols-3">
        {load.cards.map((c) => (
          <li key={c.kind} className="h-full">
            <PolicyCardView
              card={c}
              onEdit={() => setEditing(c.kind)}
              onVersions={() => setVersionsOf(c)}
            />
          </li>
        ))}
      </ul>
      <p className="type-caption text-muted">{t("ops.policies.rule")}</p>
      <PolicyEditorDrawer
        kind={editing}
        latest={card?.latest ?? null}
        noteMax={load.noteMax}
        onClose={() => setEditing(null)}
        onPublish={async (content, note) => {
          const kind = editing!;
          const version = await load.publish(kind, content, note);
          toast.success(
            t("ops.policies.publishedToast", { kind: t(`ops.policies.kind.${kind}`), version }),
          );
        }}
      />
      <VersionsDrawer card={versionsOf} onClose={() => setVersionsOf(null)} />
    </div>
  );
}

function PolicyCardView({
  card,
  onEdit,
  onVersions,
}: {
  card: PolicyCard;
  onEdit: () => void;
  onVersions: () => void;
}) {
  const { t, locale, format } = useI18n();
  const latest = card.latest;
  const name = t(`ops.policies.kind.${card.kind}`);
  const title = latest ? (latest.content.title[locale as "en"] ?? latest.content.title.en) : null;
  return (
    <article
      aria-label={name}
      className="flex h-full flex-col gap-3 rounded-surface border border-separator bg-surface p-4"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 type-small font-semibold">
          <span
            aria-hidden
            className="grid size-7 place-items-center rounded-control bg-accent-soft text-accent-soft-foreground shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--mark)_55%,transparent)]"
          >
            <FileText className="size-4" />
          </span>
          {name}
        </h2>
        {latest ? (
          <Chip color="success" size="sm" variant="soft">
            <CircleCheck aria-hidden className="size-3" />
            <Chip.Label>{t("ops.policies.versionNo", { version: latest.version })}</Chip.Label>
          </Chip>
        ) : (
          <Chip size="sm" variant="secondary">
            <Chip.Label>{t("ops.policies.noTemplate")}</Chip.Label>
          </Chip>
        )}
      </div>
      {latest ? (
        <>
          <p className="type-small font-semibold" dir="auto">
            {title}
          </p>
          <p className="type-small text-muted">
            {t("ops.policies.sectionCount", { count: latest.content.sections.length })}
          </p>
          <LanguageChips
            gapName={(gap) =>
              gap === "title"
                ? t("ops.policies.gap.title")
                : (latest.content.sections.find((s) => s.id === gap)?.heading[locale as "en"] ??
                    latest.content.sections.find((s) => s.id === gap)?.heading.en) ||
                  gap
            }
            gaps={policyReadiness(latest.content).gaps}
            ready={policyReadiness(latest.content).percent}
          />
          <p className="type-caption text-muted">
            {t("ops.policies.publishedBy", {
              name: latest.publishedBy,
              at: moment(format, latest.publishedAt, (time) => t("ops.words.today", { time })),
            })}
          </p>
          {latest.note ? (
            <p className="type-small text-muted" dir="auto">
              {`“${latest.note}”`}
            </p>
          ) : null}
        </>
      ) : (
        <p className="type-small text-muted">{t("ops.policies.noTemplateBody")}</p>
      )}
      <div className="flex flex-wrap items-center gap-2 type-small">
        <span className="type-caption text-muted">{t("ops.policies.shownIn")}</span>
        {SITE_POLICY_SHOWN_IN[card.kind].map((place) => (
          <Tag key={place}>{t.dynamic(`ops.policies.place.${place}`, place)}</Tag>
        ))}
      </div>
      <div className="mt-auto flex items-center justify-between gap-2 border-t border-separator pt-3">
        <Button
          isDisabled={card.versions.length === 0}
          size="sm"
          variant="outline"
          onPress={onVersions}
        >
          <ClockArrowRotateLeft aria-hidden className="size-4" />
          {t("ops.policies.versions")}
        </Button>
        <Button size="sm" variant="secondary" onPress={onEdit}>
          <Pencil aria-hidden className="size-4" />
          {t("ops.policies.newVersion")}
        </Button>
      </div>
    </article>
  );
}

function VersionsDrawer({ card, onClose }: { card: PolicyCard | null; onClose: () => void }) {
  const { t, format } = useI18n();
  return (
    <DetailDrawer
      eyebrow={card ? t(`ops.policies.kind.${card.kind}`) : undefined}
      isOpen={card !== null}
      title={t("ops.policies.versions")}
      onClose={onClose}
    >
      {card ? (
        <ul aria-label={t("ops.policies.versions")} className="flex flex-col gap-1">
          {card.versions.map((v) => (
            <li
              key={v.version}
              className="flex items-start justify-between gap-3 rounded-control px-2 py-2"
            >
              <div className="flex items-start gap-4">
                <span className="w-8 type-small font-bold tabular-nums">
                  {t("ops.policies.versionNo", { version: v.version })}
                </span>
                <div className="type-small">
                  <p>{v.publishedBy}</p>
                  <p className="type-caption text-muted">
                    {moment(format, v.publishedAt, (time) => t("ops.words.today", { time }))}
                  </p>
                  {v.note ? (
                    <p className="mt-1 type-caption text-muted" dir="auto">
                      {`“${v.note}”`}
                    </p>
                  ) : null}
                </div>
              </div>
              {v.version === card.latest?.version ? (
                <Chip color="success" size="sm" variant="soft">
                  <CircleCheck aria-hidden className="size-3" />
                  <Chip.Label>{t("ops.policies.newest")}</Chip.Label>
                </Chip>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </DetailDrawer>
  );
}
