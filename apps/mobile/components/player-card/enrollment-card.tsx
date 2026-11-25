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
  type PlayerCardView,
  type SpecialCardKind,
} from "@academorix/domain";
import * as Haptics from "@/lib/haptics";
import { Button } from "heroui-native";
import { Award, Camera, ImageIcon, Trophy } from "lucide-react-native";
import { useEffect, useMemo, useState } from "react";
import { Alert, Pressable, ScrollView, Text, View } from "react-native";
import { router } from "expo-router";

import { useToast } from "@/lib/toast";
import { AiMark } from "@/components/ui/ai-mark";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Icon } from "@/components/ui/icon";
import { useIsWide } from "@/components/ui/adaptive";
import { pickCardPhoto } from "@/lib/card-photo";
import { discardLocal, pickImage } from "@/lib/media";
import { uploadSourceFromUri } from "@/lib/upload-source";
import { uploadsUnavailableText } from "@/lib/uploads-unavailable";
import { rememberTier, seenTier } from "@/lib/card-tiers";
import { useT } from "@/lib/i18n";
import { useModuleOn } from "@/lib/modules";
import { sportTheme } from "@/lib/sport-theme";

import { CardHistory } from "./card-history";
import { EvolvedMoment } from "./evolved-moment";
import { PlayerCard, type ExtraBadge } from "./player-card";
import { ShareCardButton } from "./share-card-button";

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
  return (
    <View
      accessible
      accessibilityLabel={
        extras.isError
          ? t("mobile.playerCard.enrollment.unavailable")
          : t("mobile.playerCard.enrollment.loading")
      }
      className="h-64 items-center justify-center rounded-md border border-border bg-surface-secondary"
    >
      {extras.isError ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("mobile.playerCard.enrollment.retry")}
          onPress={() => void extras.refetch()}
        >
          <Text className="font-body-semibold text-sm text-foreground">
            {t("mobile.playerCard.enrollment.retry")}
          </Text>
        </Pressable>
      ) : null}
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
  const goals = useAthleteGoals(a.id);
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

  return (
    <View testID={`progress.card.${enrollment.id}`} className="gap-3">
      <View style={wide ? { maxWidth: 560, width: "100%", alignSelf: "center" } : undefined}>
        <EvolvedMoment evolution={evolution} onDone={() => rememberTier(enrollment.id, base.tier)}>
          <PlayerCard
            card={card}
            portrait={portrait}
            badges={badges}
            extraBadges={extraBadges}
            size={wide ? "large" : "regular"}
          />
        </EvolvedMoment>
      </View>

      {hide ? (
        <Text className="px-1 font-body text-xs text-muted">
          {t("mobile.playerCard.enrollment.tierOnly", { age: x.hideNumbersUnderAge })}
        </Text>
      ) : null}

      {specials.length ? (
        <SpecialRail
          specials={specials}
          showing={showing}
          onToggle={(k) => setShowing((s) => (s === k ? null : k))}
          base={base}
        />
      ) : null}

      <View className="flex-row flex-wrap items-center justify-end gap-2">
        {x.can.setPhoto ? <PhotoButton athleteId={a.id} x={x} /> : null}
        {x.can.makeAvatar ? <AvatarButton x={x} name={a.firstName} /> : null}
        {canAward ? (
          <Button
            variant="secondary"
            size="sm"
            testID={`playerCard.award.${a.id}`}
            onPress={() =>
              router.push({
                pathname: "/player-card/award-special",
                params: { athleteId: a.id, sportKey: enrollment.sportKey },
              })
            }
            accessibilityLabel={t("mobile.playerCard.enrollment.awardA11y", { name: a.firstName })}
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
      {!x.photoConsent && (x.can.awardSpecial || detail.can.editConsents) ? (
        <Text className="px-1 text-right font-body text-xs text-muted">
          {t("mobile.playerCard.enrollment.noPhotoConsent")}
        </Text>
      ) : null}

      {Object.keys(enrollment.attributes).length === 0 ? (
        <View className="gap-0.5 px-1">
          <Text className="font-body-semibold text-sm text-foreground">
            {theme.empty.card.title}
          </Text>
          <Text className="font-body text-sm text-muted">{theme.empty.card.description}</Text>
        </View>
      ) : null}
      <CardHistory entries={history} />
    </View>
  );
}

/** The special cards held, as small cards; tap one to dress the big card in it. */
function SpecialRail({
  specials,
  showing,
  onToggle,
  base,
}: {
  specials: readonly PlayerCardExtras["specials"][number][];
  showing: SpecialCardKind | null;
  onToggle: (k: SpecialCardKind) => void;
  base: PlayerCardView;
}) {
  const t = useT();
  return (
    <View className="gap-2">
      <Text className="px-1 font-body-semibold text-xs uppercase tracking-wider text-muted">
        {t("mobile.playerCard.enrollment.specialCards")}
      </Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerClassName="gap-3 px-1"
      >
        {specials.map((s) => (
          <Pressable
            key={s.id}
            accessibilityRole="button"
            accessibilityState={{ selected: showing === s.kind }}
            accessibilityLabel={t("mobile.playerCard.enrollment.specialA11y", {
              label: s.title ? `${s.label}, ${s.title}` : s.label,
              by: s.awardedByName,
              showing: showing === s.kind ? "yes" : "no",
            })}
            onPress={() => onToggle(s.kind)}
            style={{ width: 200, opacity: showing && showing !== s.kind ? 0.6 : 1 }}
          >
            <PlayerCard card={withSpecial(base, specialBadge(s))} compact />
          </Pressable>
        ))}
      </ScrollView>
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
  const has = x.portrait.kind !== "silhouette";

  const fail = (label: string) => {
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
      return fail(
        e instanceof Error ? e.message : t("mobile.playerCard.enrollment.photoSaveFailed"),
      );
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
        onError: (e) =>
          fail(e instanceof Error ? e.message : t("mobile.playerCard.enrollment.photoSaveFailed")),
      },
    );
  };

  const busy = lifting || uploading || set.isPending;
  return (
    <Button
      variant="secondary"
      size="sm"
      isDisabled={busy}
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
  const [busy, setBusy] = useState(false);
  const remake = Boolean(x.avatarFileId);

  const fail = (label: string) => {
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
      else fail(e instanceof Error ? e.message : t("mobile.playerCard.avatar.failed"));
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
      isDisabled={busy}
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
