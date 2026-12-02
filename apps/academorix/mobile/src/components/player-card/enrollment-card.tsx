import type { AthleteDetail, PlayerCardExtras } from "@academorix/api";
import {
  useAthleteGoals,
  useCardPortrait,
  useCreateCardAvatar,
  useFileUpload,
  usePlayerCardExtras,
  useSetCardPhoto,
} from "@academorix/api/react";
import {
  buildPlayerCard,
  cardHistory,
  detectEvolution,
  hideCardNumbers,
  latestSpecials,
  specialBadge,
  withSpecial,
  type CardHistorySource,
  type SpecialCardKind,
} from "@academorix/domain";
import * as Haptics from "@/src/functions/haptics.function";
import { Button, Skeleton } from "heroui-native";
import { Award, Camera, ImageIcon, RotateCw, Trophy } from "lucide-react-native";
import { useEffect, useMemo, useState } from "react";
import { Alert, Text, View } from "react-native";
import { router } from "expo-router";

import { useToast } from "@/src/functions/toast.function";
import { AiMark } from "@/src/components/ui/ai-mark";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Icon } from "@/src/components/ui/icon";
import { Rise } from "@/src/components/ui/rise";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { useIsWide } from "@/src/components/ui/adaptive";
import { pickCardPhoto } from "@/src/functions/card-photo.function";
import { discardLocal, pickImage } from "@/src/functions/media.function";
import { uploadSourceFromUri } from "@/src/functions/upload-source.function";
import { uploadsUnavailableText } from "@/src/functions/uploads-unavailable.function";
import { rememberTier, seenTier } from "@/src/functions/card-tiers.function";
import { toastFailure } from "@/src/components/commerce/feedback";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { useT } from "@/src/components/i18n/i18n";
import { useModuleOn } from "@/src/functions/modules.function";
import { sportTheme } from "@/src/functions/sport-theme.function";

import { CardBack } from "./card-back";
import { backRows } from "./card-back-rows";
import { FlipCard } from "./card-flip";
import { CardHistory } from "./card-history";
import { EvolvedMoment } from "./evolved-moment";
import { PlayerCard, type ExtraBadge } from "./player-card";
import { ShareCardButton } from "./share-card-button";
import { TrophyShelf } from "./trophy-shelf";

type EnrollmentOf<D extends AthleteDetail> = D["enrollments"][number];

function seasonLabel(e: EnrollmentOf<AthleteDetail>): string {
  const named = (e as { seasonName?: string }).seasonName;
  return named || `${e.team.name} · ${e.startedOn.slice(0, 4)}`;
}

/**
 * One enrollment's player card (coach profile, athlete and family Progress): the card built
 * from the registry, dressed by the server's `playerCardExtras` — numbers hidden for a junior
 * under the academy's age, the consent-checked portrait, special cards as badges and a rail —
 * plus the evolved moment, the consent-gated share, photo upload (coach / guardian) and the
 * coach's "Award special card".
 *
 * Until the extras arrive the card isn't drawn: showing numbers first and hiding them a moment
 * later would leak exactly what the academy chose to hide.
 */
export function EnrollmentCard({
  detail,
  enrollment,
}: {
  detail: AthleteDetail;
  enrollment: EnrollmentOf<AthleteDetail>;
}) {
  const t = useT();
  const extras = usePlayerCardExtras(detail.athlete.id);
  if (extras.data) return <Loaded detail={detail} enrollment={enrollment} x={extras.data} />;
  // The card is never drawn before the extras arrive (numbers could leak), so the wait and the
  // failure are card-shaped: a placeholder of the card's own size, or a quiet panel with a retry.
  if (extras.isError)
    return (
      <View
        testID={`progress.card.${enrollment.id}.error`}
        accessible
        accessibilityLabel={t("mobile.playerCard.enrollment.unavailable")}
        className="h-64 items-center justify-center gap-3 rounded-md border border-border bg-surface-secondary px-6"
      >
        <Text className="text-center font-body text-sm text-muted">
          {t("mobile.playerCard.enrollment.unavailable")}
        </Text>
        <Button
          variant="secondary"
          size="sm"
          className="min-h-11"
          testID={`progress.card.${enrollment.id}.retry`}
          accessibilityLabel={t("mobile.playerCard.enrollment.retry")}
          onPress={() => void extras.refetch()}
        >
          <Button.Label className="font-body-semibold">
            {t("mobile.playerCard.enrollment.retry")}
          </Button.Label>
        </Button>
      </View>
    );
  return (
    <View
      testID={`progress.card.${enrollment.id}.loading`}
      accessible
      accessibilityLabel={t("mobile.playerCard.enrollment.loading")}
    >
      <Skeleton className="h-72 w-full rounded-md" />
    </View>
  );
}

function Loaded({
  detail,
  enrollment,
  x,
}: {
  detail: AthleteDetail;
  enrollment: EnrollmentOf<AthleteDetail>;
  x: PlayerCardExtras;
}) {
  const a = detail.athlete;
  const t = useT();
  const theme = sportTheme(t, enrollment.sportKey);
  const wide = useIsWide();
  const hide = x.numbersHidden;
  const online = useIsOnline();
  // The stylised avatar (row 12.25) once its render is signed; the server's portrait until then.
  const portrait = useCardPortrait(x) ?? x.portrait;

  const base = useMemo(() => {
    const c = buildPlayerCard({
      sportKey: enrollment.sportKey,
      values: enrollment.attributes,
      athlete: { firstName: a.firstName, lastName: a.lastName },
      group: enrollment.team.name,
      ageGroup: enrollment.team.ageGroup,
    });
    return hide ? hideCardNumbers(c) : c;
  }, [enrollment, a.firstName, a.lastName, hide]);

  const specials = useMemo(
    () => latestSpecials(x.specials.filter((s) => s.sportKey === enrollment.sportKey)),
    [x.specials, enrollment.sportKey],
  );
  const badges = useMemo(() => specials.map(specialBadge), [specials]);
  // Achieved goals grant the "Goal achieved" award: one badge with the count.
  // The goal badge only while goals is on (the server refuses it while off).
  const goalsOn = useModuleOn("goals");
  const goals = useAthleteGoals(goalsOn ? a.id : null);
  const achieved = goals.data?.past.filter((g) => g.status === "achieved").length ?? 0;
  const extraBadges = useMemo<ExtraBadge[]>(
    () =>
      achieved
        ? [
            {
              key: "goal-achieved",
              label: t("mobile.goals.badge", { count: achieved }),
              icon: Trophy,
            },
          ]
        : [],
    [achieved, t],
  );
  const [showing, setShowing] = useState<SpecialCardKind | null>(null);
  const shown = specials.find((s) => s.kind === showing);
  const card = shown ? withSpecial(base, specialBadge(shown)) : base;

  // Seen once per mount; the moment plays when the stored tier is lower than today's.
  const [before] = useState(() => seenTier(enrollment.id));
  const evolution = useMemo(() => detectEvolution({ tier: before }, base), [before, base]);
  useEffect(() => {
    // Nothing to celebrate (first sight, same tier or lower): record today's tier now.
    if (!evolution && base.tier !== before) rememberTier(enrollment.id, base.tier);
  }, [evolution, base.tier, before, enrollment.id]);

  const history = useMemo(() => {
    const bySeason = new Map<string, EnrollmentOf<AthleteDetail>>();
    // Past seasons first so the current season's own enrollment wins its season slot.
    for (const e of [...detail.pastEnrollments, ...detail.enrollments])
      if (
        e.sportKey === enrollment.sportKey &&
        (!bySeason.has(e.seasonId) || e.id === enrollment.id)
      )
        bySeason.set(e.seasonId, e);
    const sources: CardHistorySource[] = [...bySeason.values()].map((e) => ({
      seasonId: e.seasonId,
      seasonName: seasonLabel(e),
      startsOn: e.startedOn,
      values: e.attributes,
      group: e.team.name,
    }));
    const entries = cardHistory(
      enrollment.sportKey,
      { firstName: a.firstName, lastName: a.lastName },
      sources,
    );
    return hide ? entries.map((e) => ({ ...e, card: hideCardNumbers(e.card) })) : entries;
  }, [
    detail.enrollments,
    detail.pastEnrollments,
    enrollment.sportKey,
    enrollment.id,
    a.firstName,
    a.lastName,
    hide,
  ]);

  // Awards is its own module (off in production): no "Award card" where it is off.
  const awardsOn = useModuleOn("awards");
  const canAward = x.can.awardSpecial && awardsOn;

  const rows = hide ? [] : backRows(card);
  const backText = rows.length
    ? rows.map((r) => `${r.label} ${r.display}`).join(", ")
    : t("mobile.playerCard.back.nothingRated");

  return (
    <View testID={`progress.card.${enrollment.id}`} className="gap-3">
      {/* The quiet tone pool of the card's programme behind the card and the controls. */}
      <ToneGlow programme={enrollment.sportKey} height={360} />
      <Rise index={0}>
        <View style={wide ? { maxWidth: 560, width: "100%", alignSelf: "center" } : undefined}>
          <EvolvedMoment
            evolution={evolution}
            onDone={() => rememberTier(enrollment.id, base.tier)}
          >
            <FlipCard
              testID={`playerCard.flip.${enrollment.id}`}
              label={`${card.summary}. ${t("mobile.playerCard.flip.toBack")}`}
              labelBack={t("mobile.playerCard.back.a11y", {
                name: card.athleteName,
                rows: backText,
              })}
              front={
                <PlayerCard
                  card={card}
                  portrait={portrait}
                  badges={badges}
                  extraBadges={extraBadges}
                  size={wide ? "large" : "regular"}
                />
              }
              back={
                <CardBack
                  card={card}
                  badges={badges}
                  extraBadges={extraBadges}
                  note={
                    hide
                      ? t("mobile.playerCard.enrollment.tierOnly", { age: x.hideNumbersUnderAge })
                      : null
                  }
                  large={wide}
                />
              }
            />
          </EvolvedMoment>
        </View>
      </Rise>

      <Rise index={1} className="gap-3">
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          className="flex-row items-center justify-center gap-1.5"
        >
          <Icon as={RotateCw} size={12} color="muted" />
          <Text className="font-body text-xs text-muted">{t("mobile.playerCard.flip.hint")}</Text>
        </View>

        {hide ? (
          <Text className="px-1 font-body text-xs text-muted">
            {t("mobile.playerCard.enrollment.tierOnly", { age: x.hideNumbersUnderAge })}
          </Text>
        ) : null}

        <View className="flex-row flex-wrap items-center justify-end gap-2">
          {x.can.setPhoto ? <PhotoButton athleteId={a.id} x={x} /> : null}
          {x.can.makeAvatar ? <AvatarButton x={x} name={a.firstName} /> : null}
          {canAward ? (
            <Button
              variant="secondary"
              size="sm"
              className="min-h-11"
              testID={`playerCard.award.${a.id}`}
              onPress={() =>
                router.push({
                  pathname: "/player-card/award-special",
                  params: { athleteId: a.id, sportKey: enrollment.sportKey },
                })
              }
              accessibilityLabel={t("mobile.playerCard.enrollment.awardA11y", {
                name: a.firstName,
              })}
            >
              <Icon as={Award} size={16} />
              <Button.Label className="font-body-semibold">
                {t("mobile.playerCard.enrollment.award")}
              </Button.Label>
            </Button>
          ) : null}
          <ShareCardButton
            card={card}
            portrait={portrait}
            sportKey={enrollment.sportKey}
            athlete={{
              id: a.id,
              firstName: a.firstName,
              lastName: a.lastName,
              age: detail.age,
              photoConsent: detail.consents.photo.granted,
            }}
          />
        </View>
        {!online && (x.can.setPhoto || x.can.makeAvatar) ? (
          <Text
            testID={`progress.card.${enrollment.id}.offline`}
            className="px-1 text-end font-body text-xs text-muted"
          >
            {t("mobile.offline.needsConnection")}
          </Text>
        ) : null}
        {!x.photoConsent && (x.can.awardSpecial || detail.can.editConsents) ? (
          <Text className="px-1 text-end font-body text-xs text-muted">
            {t("mobile.playerCard.enrollment.noPhotoConsent")}
          </Text>
        ) : null}
      </Rise>

      <Rise index={2}>
        <TrophyShelf
          testIDPrefix={`playerCard.trophy.${enrollment.id}`}
          specials={specials}
          extras={extraBadges}
          showing={showing}
          onToggle={(k) => setShowing((cur) => (cur === k ? null : k))}
        />
      </Rise>

      {Object.keys(enrollment.attributes).length === 0 ? (
        <View className="gap-0.5 px-1">
          <Text className="font-body-semibold text-sm text-foreground">
            {theme.empty.card.title}
          </Text>
          <Text className="font-body text-sm text-muted">{theme.empty.card.description}</Text>
        </View>
      ) : null}
      <Rise index={3}>
        <CardHistory entries={history} />
      </Rise>
    </View>
  );
}

function PhotoButton({
  athleteId,
  x,
}: {
  athleteId: PlayerCardExtras["athleteId"];
  x: PlayerCardExtras;
}) {
  const t = useT();
  const set = useSetCardPhoto();
  const upload = useFileUpload({ purpose: "card_photo" });
  const { toast } = useToast();
  const [lifting, setLifting] = useState(false);
  const [uploading, setUploading] = useState(false);
  const online = useIsOnline();
  const has = x.portrait.kind !== "silhouette";

  // A refusal or a failed upload goes through the one failure path (server words, error buzz).
  const fail = (label: string, e?: unknown) => {
    if (e !== undefined) return toastFailure(toast, label, e);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    toast.show({ variant: "danger", label });
  };

  /** Upload one picked image privately; null when it didn't pass the virus scan. */
  const send = async (uri: string, name: string) => {
    const file = await upload.upload(await uploadSourceFromUri(uri, name));
    const status = file.status === "clean" ? "clean" : await upload.pollStatus(file.id);
    return status === "clean" ? file.id : null;
  };

  const onPick = async () => {
    const r = await pickCardPhoto("library", () => setLifting(true));
    setLifting(false);
    if (!r.ok) {
      if (r.reason === "denied")
        toast.show({ variant: "warning", label: t("mobile.playerCard.enrollment.photoDenied") });
      return;
    }
    // The photo (and its cut-out) go to the academy's private storage, so every viewer of the
    // card sees them, not only this phone.
    setUploading(true);
    let photoUri: string | null = null;
    let cutoutUri: string | null = null;
    try {
      photoUri = await send(r.photoUri, "card-photo");
      cutoutUri = photoUri && r.cutoutUri ? await send(r.cutoutUri, "card-cutout") : null;
    } catch (e) {
      // No scanner here (ACA-2192): the card keeps its current portrait; say why.
      const unavailable = uploadsUnavailableText(t, e);
      if (unavailable) return void toast.show({ variant: "warning", label: unavailable });
      return fail(t("mobile.playerCard.enrollment.photoSaveFailed"), e);
    } finally {
      setUploading(false);
      discardLocal(r.photoUri);
      discardLocal(r.cutoutUri);
    }
    if (!photoUri) return fail(t("mobile.playerCard.avatar.notClean"));
    set.mutate(
      { athleteId, photoUri, cutoutUri },
      {
        onSuccess: () => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          toast.show({
            variant: "success",
            label: cutoutUri
              ? t("mobile.playerCard.enrollment.photoAddedCutout")
              : t("mobile.playerCard.enrollment.photoAdded"),
          });
        },
        onError: (e) => fail(t("mobile.playerCard.enrollment.photoSaveFailed"), e),
      },
    );
  };

  const busy = lifting || uploading || set.isPending;
  return (
    <Button
      variant="secondary"
      size="sm"
      className="min-h-11"
      testID={`playerCard.photo.${athleteId}`}
      isDisabled={busy || !online}
      onPress={() => void onPick()}
      accessibilityLabel={
        has
          ? t("mobile.playerCard.enrollment.changePhotoA11y")
          : t("mobile.playerCard.enrollment.addPhotoA11y")
      }
    >
      {busy ? <ButtonSpinner /> : <Icon as={has ? ImageIcon : Camera} size={16} />}
      <Button.Label className="font-body-semibold">
        {lifting
          ? t("mobile.playerCard.enrollment.removingBackground")
          : has
            ? t("mobile.playerCard.enrollment.changePhoto")
            : t("mobile.playerCard.enrollment.addPhoto")}
      </Button.Label>
    </Button>
  );
}

/**
 * Make (or remake) the stylised avatar (row 12.25), the mobile twin of the console control. The
 * photo goes to the avatar provider, so the person agrees first, then picks; the upload must
 * pass the virus scan before it is sent. Shown only on the server's `can.makeAvatar`.
 */
function AvatarButton({ x, name }: { x: PlayerCardExtras; name: string }) {
  const t = useT();
  const { toast } = useToast();
  const upload = useFileUpload({ purpose: "card_photo" });
  const create = useCreateCardAvatar();
  const online = useIsOnline();
  const [busy, setBusy] = useState(false);
  const remake = Boolean(x.avatarFileId);

  // A refusal or a failed upload goes through the one failure path (server words, error buzz).
  const fail = (label: string, e?: unknown) => {
    if (e !== undefined) return toastFailure(toast, label, e);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    toast.show({ variant: "danger", label });
  };

  const make = async () => {
    const r = await pickImage("library", { purpose: "card-photo" });
    if (!r.ok) {
      if (r.reason === "denied")
        toast.show({ variant: "warning", label: t("mobile.playerCard.enrollment.photoDenied") });
      return;
    }
    setBusy(true);
    try {
      const file = await upload.upload(await uploadSourceFromUri(r.uri, "avatar-photo"));
      const status = file.status === "clean" ? "clean" : await upload.pollStatus(file.id);
      if (status !== "clean") return fail(t("mobile.playerCard.avatar.notClean"));
      await create.mutateAsync({ athleteId: x.athleteId, photoFileId: file.id });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({ variant: "success", label: t("mobile.playerCard.avatar.made", { name }) });
    } catch (e) {
      // No scanner here (ACA-2192): no photo can be sent yet; say why.
      const unavailable = uploadsUnavailableText(t, e);
      if (unavailable) toast.show({ variant: "warning", label: unavailable });
      else fail(t("mobile.playerCard.avatar.failed"), e);
    } finally {
      discardLocal(r.uri);
      setBusy(false);
    }
  };

  const ask = () =>
    Alert.alert(t("mobile.playerCard.avatar.confirmTitle"), t("mobile.playerCard.avatar.help"), [
      { text: t("common.cancel"), style: "cancel" },
      { text: t("mobile.playerCard.avatar.choosePhoto"), onPress: () => void make() },
    ]);

  return (
    <Button
      variant="secondary"
      size="sm"
      className="min-h-11"
      isDisabled={busy || !online}
      onPress={ask}
      testID={`playerCard.avatar.${x.athleteId}`}
      accessibilityLabel={
        remake
          ? t("mobile.playerCard.avatar.remakeA11y", { name })
          : t("mobile.playerCard.avatar.makeA11y", { name })
      }
    >
      {busy ? <ButtonSpinner /> : <AiMark size={16} />}
      <Button.Label className="font-body-semibold">
        {busy
          ? t("mobile.playerCard.avatar.making")
          : remake
            ? t("mobile.playerCard.avatar.remake")
            : t("mobile.playerCard.avatar.make")}
      </Button.Label>
    </Button>
  );
}
