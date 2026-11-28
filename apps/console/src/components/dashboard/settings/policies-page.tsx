import { useCan } from "@refinedev/core";
import { POLICY_KINDS, type PolicyDocument, type PolicyKind } from "@academorix/api";
import {
  useDiscardPolicyDraft,
  usePolicies,
  usePolicyVersions,
  usePublishPolicy,
  useSavePolicyDraft,
  useStartPolicyFromStarter,
} from "@academorix/api/react";
import { Button, Chip, Description, Label, TextArea, TextField } from "@heroui/react";
import { useState } from "react";

import { Notice } from "@/components/platform/notice";
import { notify } from "@/components/platform/notify";
import { useI18n } from "@/lib/i18n";

import { ConfirmDialog } from "../crud";
import { ErrorNote, FormSkeleton, RowsSkeleton } from "../ui";
import { ReadOnlyNote, SettingsCard, SettingsPage, SettingsRow, SettingsRows } from "./kit";

/*
 * Settings → Policies (row E10): terms, refund and privacy as the academy's own texts, each with a
 * Draft, Publish and the version history (who, when). Starter texts, prefilled from the academy's
 * facts, appear only while the platform flag allows them and are always marked "Starter text, not
 * legal advice". Who may edit is the server's answer (`scope-settings` edit).
 */

const STARTER_NOTICE_KEY = "console.settings.policies.starterNotice";

export function PoliciesPage() {
  const { t } = useI18n();
  const policies = usePolicies();
  const can = useCan({ resource: "scope-settings", action: "edit" });
  const editable = can.data?.can ?? false;

  return (
    <SettingsPage
      description={t("console.settings.policies.description")}
      // The academy's own texts (`PUT /policies/:kind/draft`, settings.tenant.edit, no scope).
      editing="academy-wide"
      itemId="policies"
      title={t("console.settings.specs.policies.title")}
    >
      {!editable ? <ReadOnlyNote /> : null}
      {policies.isError ? (
        <ErrorNote error={policies.error} onRetry={() => void policies.refetch()} />
      ) : !policies.data ? (
        <FormSkeleton label={t("console.settings.loading")} rows={5} />
      ) : (
        POLICY_KINDS.map((kind) => (
          <PolicyCard
            key={kind}
            doc={
              policies.data.policies.find((p) => p.kind === kind) ?? {
                kind,
                draft: null,
                published: null,
              }
            }
            editable={editable}
            starterAvailable={policies.data.starterAvailable}
          />
        ))
      )}
    </SettingsPage>
  );
}

function PolicyCard({
  doc,
  editable,
  starterAvailable,
}: {
  doc: PolicyDocument;
  editable: boolean;
  starterAvailable: boolean;
}) {
  const { t, formatLocale } = useI18n();
  const kind = doc.kind;
  const when = new Intl.DateTimeFormat(formatLocale, { dateStyle: "medium", timeStyle: "short" });
  const saved = doc.draft?.body ?? doc.published?.body ?? "";
  const [text, setText] = useState(saved);
  const [showHistory, setShowHistory] = useState(false);
  const [confirm, setConfirm] = useState<"starter" | "discard" | "publish" | null>(null);
  const save = useSavePolicyDraft();
  const discard = useDiscardPolicyDraft();
  const starter = useStartPolicyFromStarter();
  const publish = usePublishPolicy();

  // The server's text replaces the box when it changes (after a save, a starter or a discard).
  const [seenSaved, setSeenSaved] = useState(saved);
  if (seenSaved !== saved) {
    setSeenSaved(saved);
    setText(saved);
  }

  const dirty = text !== saved;
  const hasUnpublished =
    dirty || (doc.draft !== null && doc.draft.body !== (doc.published?.body ?? null));
  const busy = save.isPending || discard.isPending || starter.isPending || publish.isPending;
  const label = t(`console.settings.specs.policies.${kind}`);
  const isStarter = doc.draft?.origin === "starter" && !dirty;

  const run = async (fn: () => Promise<unknown>, done: string) => {
    try {
      await fn();
      notify.success(done);
    } catch (e) {
      notify.apiError(e);
    }
  };

  return (
    <SettingsCard
      helper={
        doc.published
          ? t("console.settings.policies.publishedLine", {
              version: doc.published.version,
              date: when.format(new Date(doc.published.publishedAt)),
              by: doc.published.publishedByName || t("console.settings.policies.unknownAuthor"),
            })
          : t("console.settings.policies.neverPublished")
      }
      title={label}
    >
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Chip color={doc.published ? "success" : "default"} size="sm" variant="soft">
          <Chip.Label>
            {doc.published
              ? t("console.settings.policies.statusPublished", { version: doc.published.version })
              : t("console.settings.policies.statusNone")}
          </Chip.Label>
        </Chip>
        {hasUnpublished ? (
          <Chip color="warning" size="sm" variant="soft">
            <Chip.Label>{t("console.settings.policies.statusDraft")}</Chip.Label>
          </Chip>
        ) : null}
      </div>
      {isStarter ? (
        <Notice className="mb-3" kind="info">
          {t(STARTER_NOTICE_KEY)}
        </Notice>
      ) : null}
      <TextField fullWidth isDisabled={!editable} value={text} onChange={setText}>
        <Label>{label}</Label>
        <TextArea rows={14} />
        <Description>{t("console.settings.policies.helper")}</Description>
      </TextField>
      {editable ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            isDisabled={!dirty || busy}
            size="sm"
            variant="secondary"
            onPress={() =>
              void run(
                () => save.mutateAsync({ kind, body: text }),
                t("console.settings.policies.draftSaved"),
              )
            }
          >
            {t("console.settings.policies.saveDraft")}
          </Button>
          <Button
            isDisabled={!text.trim() || !hasUnpublished || busy}
            size="sm"
            variant="primary"
            onPress={() => setConfirm("publish")}
          >
            {t("console.settings.policies.publish")}
          </Button>
          {doc.draft ? (
            <Button
              isDisabled={busy}
              size="sm"
              variant="tertiary"
              onPress={() => setConfirm("discard")}
            >
              {t("console.settings.policies.discard")}
            </Button>
          ) : null}
          {starterAvailable ? (
            <Button
              isDisabled={busy}
              size="sm"
              variant="tertiary"
              onPress={() => (text.trim() ? setConfirm("starter") : void applyStarter())}
            >
              {t("console.settings.policies.useStarter")}
            </Button>
          ) : null}
        </div>
      ) : null}
      <div className="mt-4 border-t border-separator pt-3">
        <Button size="sm" variant="tertiary" onPress={() => setShowHistory((v) => !v)}>
          {showHistory
            ? t("console.settings.policies.hideHistory")
            : t("console.settings.policies.showHistory")}
        </Button>
        {showHistory ? <PolicyHistory kind={kind} /> : null}
      </div>
      <ConfirmDialog
        isOpen={confirm !== null}
        spec={
          confirm
            ? {
                title: t(`console.settings.policies.confirm.${confirm}.title`, { name: label }),
                body: t(`console.settings.policies.confirm.${confirm}.body`),
                confirmLabel: t(`console.settings.policies.confirm.${confirm}.action`),
                tone: confirm === "discard" ? "danger" : "default",
              }
            : null
        }
        onConfirm={async () => {
          if (confirm === "starter") await applyStarter();
          else if (confirm === "discard")
            await run(
              () => discard.mutateAsync({ kind }),
              t("console.settings.policies.draftDiscarded"),
            );
          else if (confirm === "publish")
            await run(
              async () => {
                if (dirty) await save.mutateAsync({ kind, body: text });
                await publish.mutateAsync({ kind });
              },
              t("console.settings.policies.published", { name: label }),
            );
        }}
        onOpenChange={(open) => !open && setConfirm(null)}
      />
    </SettingsCard>
  );

  function applyStarter() {
    return run(() => starter.mutateAsync({ kind }), t("console.settings.policies.starterApplied"));
  }
}

function PolicyHistory({ kind }: { kind: PolicyKind }) {
  const { t, formatLocale } = useI18n();
  const versions = usePolicyVersions(kind);
  const when = new Intl.DateTimeFormat(formatLocale, { dateStyle: "medium", timeStyle: "short" });
  if (versions.isPending) return <RowsSkeleton label={t("console.settings.loading")} rows={2} />;
  if (versions.isError)
    return <ErrorNote error={versions.error} onRetry={() => void versions.refetch()} />;
  if (!versions.data.length)
    return (
      <p className="type-small py-3 text-muted">{t("console.settings.policies.noVersions")}</p>
    );
  return (
    <SettingsRows>
      {versions.data.map((v) => (
        <SettingsRow
          key={v.version}
          description={t("console.settings.policies.versionRow", {
            date: when.format(new Date(v.publishedAt)),
            by: v.publishedByName || t("console.settings.policies.unknownAuthor"),
          })}
          label={t("console.settings.policies.versionLabel", { version: v.version })}
        />
      ))}
    </SettingsRows>
  );
}
