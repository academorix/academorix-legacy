import type { StoryCaptions, StoryDraft } from "@academorix/api";
import {
  useApproveStoryDraft,
  useDiscardStoryDraft,
  useEditStoryDraft,
  useFlag,
  useStoryDrafts,
} from "@academorix/api/react";
import { Stack } from "expo-router";
import { Button, Spinner } from "heroui-native";
import { useState } from "react";
import { Text, View } from "react-native";

import { AiDraftLabel } from "@/src/components/ui/ai-draft-label";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Empty } from "@/src/components/ui/empty";
import { FormField } from "@/src/components/ui/form-field";
import { MessageScreen } from "@/src/components/ui/message-screen";
import { Pill } from "@/src/components/ui/pill";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { HeroPoster } from "@/src/components/ui/hero-poster";
import { Rise } from "@/src/components/ui/rise";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { DataNum } from "@/src/components/ui/typography";
import { SwitchRow } from "@/src/components/ui/switch-row";
import { ViewSegment } from "@/src/components/ui/view-segment";
import { useIsOnline } from "@/src/functions/connectivity.function";
import * as Haptics from "@/src/functions/haptics.function";
import { toastFailure } from "@/src/components/commerce/feedback";
import { useI18n } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";
import { useToast } from "@/src/functions/toast.function";

/**
 * Story drafts for coaches (plan ai-full-scope §17, "Stories" artboard). Branded drafts from match
 * moments, milestones, results, training highlights and the drill of the week wait here for the team's
 * coach (or a media admin) to approve and post, edit or discard. The consent check is shown as counts
 * (children left out for want of photo consent, photos removed); the server refuses a caption naming
 * the other team or a left-out child. Who may decide is the server's answer (`canApprove`).
 */
const LANGS = ["en", "ar", "ru"] as const;
type Lang = (typeof LANGS)[number];

export default function StoryDraftsScreen() {
  const { t } = useI18n();
  const on = useFlag("stories.auto") === true;
  const q = useStoryDrafts({ status: "open" }, on);
  if (!on)
    return (
      <MessageScreen
        headerTitle={t("mobile.stories.title")}
        illustration="onboarding"
        title={t("mobile.stories.title")}
        description={t("mobile.stories.unavailable")}
        testID="stories.drafts.off"
      />
    );
  return (
    <QueryState query={q} title={t("mobile.queryState.title.storyDrafts")}>
      {(r) => (
        <Screen onRefresh={q.refetch}>
          <Stack.Screen options={{ title: t("mobile.stories.title") }} />
          <HeroPoster
            index={0}
            testID="stories.drafts.poster"
            eyebrow={t("mobile.community.title")}
            title={t("mobile.stories.title")}
          />
          <Rise index={1} className="gap-2">
            <Text className="font-body text-sm text-muted">
              {t(r.autoPublishScoreCards ? "mobile.stories.autoOn" : "mobile.stories.autoOff")}
            </Text>
            {r.communityReady ? null : (
              <Text className="font-body text-sm text-muted">
                {t("mobile.stories.communityPending")}
              </Text>
            )}
          </Rise>
          {r.drafts.length === 0 ? (
            <Empty
              illustration="onboarding"
              title={t("mobile.stories.emptyTitle")}
              description={t("mobile.stories.emptyBody")}
            />
          ) : (
            r.drafts.map((d, i) => (
              <Rise key={d.id} index={i + 2}>
                <DraftCard draft={d} canApprove={r.canApprove} />
              </Rise>
            ))
          )}
        </Screen>
      )}
    </QueryState>
  );
}

function Preview({ draft }: { draft: StoryDraft }) {
  const { t } = useI18n();
  const c = draft.card;
  return (
    <View
      accessible
      accessibilityLabel={t("mobile.stories.preview")}
      className="gap-2 rounded-xl border-4 p-4"
      style={{ backgroundColor: c.colors.background, borderColor: c.colors.accent }}
    >
      <Text className="font-body-semibold text-sm" style={{ color: c.colors.ink }}>
        {memberText(c.teamName)}
      </Text>
      {c.frame === "victory" ? (
        <Text className="font-heading text-sm uppercase" style={{ color: c.colors.ink }}>
          {t("mobile.stories.victory")}
        </Text>
      ) : null}
      {c.score ? (
        <DataNum className="text-4xl" style={{ color: c.colors.ink }}>
          {c.score.ours}–{c.score.theirs}
        </DataNum>
      ) : null}
      {c.label ? (
        <Text className="font-body-semibold text-base" style={{ color: c.colors.ink }}>
          {memberText(c.label)}
        </Text>
      ) : null}
      {c.result ? (
        <Text className="font-body text-base" style={{ color: c.colors.ink }}>
          {memberText(c.result)}
        </Text>
      ) : null}
      {c.names.length ? (
        <Text className="font-body text-sm" style={{ color: c.colors.ink }}>
          {memberText(c.names.join(" · "))}
        </Text>
      ) : null}
    </View>
  );
}

function DraftCard({ draft, canApprove }: { draft: StoryDraft; canApprove: boolean }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const approve = useApproveStoryDraft();
  const discard = useDiscardStoryDraft();
  const edit = useEditStoryDraft();
  const online = useIsOnline();
  const [lang, setLang] = useState<Lang>("en");
  const [editing, setEditing] = useState(false);
  const [captions, setCaptions] = useState<StoryCaptions>(draft.captions);
  const open = canApprove && (draft.status === "needs_approval" || draft.status === "draft");
  const c = draft.consentCheck;
  const done = (label: string, after?: () => void) => ({
    onSuccess: () => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({ variant: "success", label });
      after?.();
    },
    onError: (e: unknown) => {
      toastFailure(toast, t("mobile.stories.error"), e);
    },
  });
  return (
    <StripeRow
      testID={`stories.draft.${draft.id}`}
      title={t(`mobile.stories.trigger.${draft.trigger}` as never)}
      subtitle={memberText(draft.teamName)}
      trailing={
        <Pill
          label={t(`mobile.stories.status.${draft.status}` as never)}
          tone={draft.status === "needs_approval" ? "warning" : "neutral"}
        />
      }
    >
      <Preview draft={draft} />

      <View className="gap-1">
        <Text className="font-body-semibold text-sm text-foreground">
          {t("mobile.stories.consent.title")}
        </Text>
        {c.tagged ? (
          <Text className="font-body text-sm text-muted">
            {t("mobile.stories.consent.tagged", { count: c.tagged })}
          </Text>
        ) : null}
        <Text className="font-body text-sm text-foreground">
          {c.leftOut
            ? t("mobile.stories.consent.leftOut", { count: c.leftOut })
            : t("mobile.stories.consent.clear")}
        </Text>
        {c.droppedMedia ? (
          <Text className="font-body text-sm text-foreground">
            {t("mobile.stories.consent.dropped", { count: c.droppedMedia })}
          </Text>
        ) : null}
        <Text className="font-body text-sm text-muted">{t("mobile.stories.consent.opponent")}</Text>
      </View>

      <View className="gap-2">
        <Text className="font-body-semibold text-sm text-foreground">
          {t("mobile.stories.captions.title")}
        </Text>
        <ViewSegment<Lang>
          accessibilityLabel={t("mobile.stories.captions.title")}
          value={lang}
          onChange={(v) => setLang((LANGS as readonly string[]).includes(v) ? v : "en")}
          options={LANGS.map((l) => ({ value: l, label: t(`mobile.stories.captions.${l}`) }))}
        />
        {editing ? (
          <FormField
            multiline
            hideLabel
            label={t("mobile.stories.captions.title")}
            value={captions[lang]}
            onChangeText={(v) => setCaptions((x) => ({ ...x, [lang]: v }))}
            accessibilityLabel={t("mobile.stories.captionA11y", {
              language: t(`mobile.stories.captions.${lang}`),
            })}
            inputProps={{
              maxLength: 500,
              style: { writingDirection: lang === "ar" ? "rtl" : "ltr" },
            }}
          />
        ) : (
          <Text
            className="font-body text-base text-foreground"
            style={{ writingDirection: lang === "ar" ? "rtl" : "ltr" }}
          >
            {draft.captions[lang]
              ? memberText(draft.captions[lang])
              : t("mobile.stories.captions.empty")}
          </Text>
        )}
        {draft.aiGenerated ? <AiDraftLabel /> : null}
      </View>

      <View className="gap-2">
        <Text className="font-body-semibold text-sm text-foreground">
          {t("mobile.stories.audience.label")}
        </Text>
        <ViewSegment<"team" | "academy">
          accessibilityLabel={t("mobile.stories.audience.label")}
          isDisabled={!open || edit.isPending || !online}
          value={draft.audience === "academy" ? "academy" : "team"}
          onChange={(v) => {
            if (!open || v === draft.audience) return;
            edit.mutate({ id: draft.id, audience: v }, done(t("mobile.stories.saved")));
          }}
          options={(["team", "academy"] as const).map((a) => ({
            value: a,
            label: t(`mobile.stories.audience.${a}`),
            accessibilityLabel: t("mobile.stories.audienceA11y", {
              audience: t(`mobile.stories.audience.${a}`),
            }),
          }))}
        />
      </View>

      <SwitchRow
        variant="plain"
        title={t("mobile.stories.highlights")}
        disabled={!open || edit.isPending || !online}
        selected={draft.saveToHighlights}
        onSelectedChange={(on) =>
          edit.mutate({ id: draft.id, saveToHighlights: on }, done(t("mobile.stories.saved")))
        }
        accessibilityLabel={t("mobile.stories.highlightsA11y")}
      />
      <Text className="font-body text-xs text-muted">
        {t("mobile.stories.expiry", { hours: draft.expiresInHours })}
      </Text>

      {open && !online ? (
        <Text
          testID={`stories.draft.${draft.id}.offline`}
          className="px-1 font-body text-sm text-muted"
        >
          {t("mobile.offline.needsConnection")}
        </Text>
      ) : null}

      {open ? (
        editing ? (
          <View className="flex-row gap-2">
            <Button
              className="min-h-11 flex-1"
              isDisabled={edit.isPending || !captions.en.trim() || !online}
              testID={`stories.draft.${draft.id}.save`}
              accessibilityLabel={t("mobile.stories.save")}
              onPress={() =>
                edit.mutate(
                  { id: draft.id, captions },
                  done(t("mobile.stories.saved"), () => setEditing(false)),
                )
              }
            >
              {edit.isPending ? <ButtonSpinner /> : null}
              <Button.Label>{t("mobile.stories.save")}</Button.Label>
            </Button>
            <Button
              className="min-h-11"
              variant="secondary"
              testID={`stories.draft.${draft.id}.cancel`}
              accessibilityLabel={t("mobile.stories.cancel")}
              onPress={() => {
                setCaptions(draft.captions);
                setEditing(false);
              }}
            >
              <Button.Label>{t("mobile.stories.cancel")}</Button.Label>
            </Button>
          </View>
        ) : (
          <View className="gap-2">
            <Button
              className="min-h-11"
              isDisabled={approve.isPending || !online}
              testID={`stories.draft.${draft.id}.approve`}
              accessibilityLabel={t("mobile.stories.approve")}
              onPress={() => approve.mutate({ id: draft.id }, done(t("mobile.stories.approved")))}
            >
              {approve.isPending ? <ButtonSpinner /> : null}
              <Button.Label>{t("mobile.stories.approve")}</Button.Label>
            </Button>
            <View className="flex-row gap-2">
              <Button
                className="min-h-11 flex-1"
                variant="secondary"
                testID={`stories.draft.${draft.id}.edit`}
                accessibilityLabel={t("mobile.stories.edit")}
                onPress={() => setEditing(true)}
              >
                <Button.Label>{t("mobile.stories.edit")}</Button.Label>
              </Button>
              <Button
                className="min-h-11 flex-1"
                variant="secondary"
                isDisabled={discard.isPending || !online}
                testID={`stories.draft.${draft.id}.discard`}
                accessibilityLabel={t("mobile.stories.discard")}
                onPress={() =>
                  discard.mutate({ id: draft.id }, done(t("mobile.stories.discarded")))
                }
              >
                {discard.isPending ? <Spinner size="sm" /> : null}
                <Button.Label>{t("mobile.stories.discard")}</Button.Label>
              </Button>
            </View>
          </View>
        )
      ) : null}
    </StripeRow>
  );
}
