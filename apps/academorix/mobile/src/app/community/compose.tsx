import { useTrack } from "@academorix/analytics/native";
import {
  useCommunityHome,
  useCommunityPost,
  useCommunityTaggable,
  useCreatePost,
  useUpdatePost,
} from "@academorix/api/react";
import type { FileDraft, Id } from "@academorix/domain";
import { useCan } from "@academorix/tenancy";
import { router, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import {
  Clapperboard,
  Image as ImageIcon,
  ImagePlus,
  ShieldCheck,
  TriangleAlert,
  X,
} from "lucide-react-native";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Text, View } from "react-native";

import { pickFile } from "@/src/components/care/pick-file";
import { pickClip } from "@/src/components/community/pick-clip";
import { FilterChip } from "@/src/components/coach/filter-chip";
import { AudiencePicker } from "@/src/components/community/audience-picker";
import { LibraryPicker } from "@/src/components/community/library-picker";
import { useReachableAudiences, useRulesGate } from "@/src/components/community/hooks";
import { useCommunityOn } from "@/src/components/community/on";
import { errorText } from "@/src/functions/error-text.function";
import { toastFailure } from "@/src/components/commerce/feedback";
import { BusyButton } from "@/src/components/ui/busy-button";
import { FormScreen } from "@/src/components/ui/form-screen";
import { Icon } from "@/src/components/ui/icon";
import { Notice } from "@/src/components/ui/notice";
import { Pill } from "@/src/components/ui/pill";
import { SwitchRow } from "@/src/components/ui/switch-row";
import { PressableScale } from "@/src/components/ui/press";
import { QueryPending, QueryState } from "@/src/components/ui/screen";
import { Image } from "@/src/components/ui/styled";
import { Eyebrow, Title } from "@/src/components/ui/typography";
import { playCommunitySound } from "@/src/functions/community-sound.function";
import { useIsOnline } from "@/src/functions/connectivity.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";
import { useToast } from "@/src/functions/toast.function";
import { FormField } from "@/src/components/ui/form-field";

function ToggleRow({
  label,
  hint,
  value,
  onChange,
  testID,
}: {
  label: string;
  hint?: string;
  value: boolean;
  onChange: (on: boolean) => void;
  testID: string;
}) {
  return (
    <SwitchRow
      variant="plain"
      testID={`${testID}.row`}
      switchTestID={testID}
      title={label}
      description={hint}
      selected={value}
      onSelectedChange={onChange}
      accessibilityLabel={label}
      className="min-h-14 gap-3 rounded-lg border border-border bg-surface px-4 py-3"
      titleClassName="font-body-semibold text-base text-foreground"
      descriptionClassName="font-body text-xs text-muted"
    />
  );
}

/*
 * The composer (a formSheet): a post or a story (exactly one photo), the audience from the places
 * the server lets me post to, words, photos, the athletes in the picture, the "no athletes are
 * shown" confirmation, comments off. With `editId` it edits my post's words, tags and comments
 * setting. The server's refusal is shown as it is worded.
 *
 * Athletes in it (ACA-3280, CommunityStoriesPhone frame 3): the author marks everyone in the
 * picture, with or without consent. Marking one whose family hasn't said yes (photo, or video for a
 * clip; the server's `photoConsent` / `videoConsent`) shows "can't be in photos" under the list and
 * stops the post until another picture is chosen or the child is taken out; nothing is sent. The
 * server still refuses a tag without consent and re-checks consent at every read.
 *
 * Pick a picture (MobileCommsStories frame 9): "Recent" is the phone's own photos; "Academy library"
 * ("Photo yes only", `LibraryPicker`) shows only to members who manage the library, as the server says.
 */
export default function Compose() {
  const { t } = useI18n();
  const { toast } = useToast();
  const track = useTrack();
  const guard = useRulesGate();
  const online = useIsOnline();
  const params = useLocalSearchParams<{ kind?: string; editId?: string }>();
  const editId = params.editId as Id<"communityPost"> | undefined;
  const home = useCommunityHome();
  const existing = useCommunityPost(editId, useCommunityOn());
  const create = useCreatePost();
  const update = useUpdatePost();

  const [kind, setKind] = useState<"post" | "story">(params.kind === "story" ? "story" : "post");
  const [path, setPath] = useState<string | null>(null);
  const [body, setBody] = useState("");
  const [photos, setPhotos] = useState<FileDraft[]>([]);
  // Library items copied into this post, by library id → the copy's preview URL (to tick them).
  const [fromLibrary, setFromLibrary] = useState<ReadonlyMap<string, string>>(new Map());
  const canLibrary = useCan("media.manage", null);
  const [source, setSource] = useState<"recent" | "library">("recent");
  const [clip, setClip] = useState<FileDraft | null>(null);
  const [tagged, setTagged] = useState<ReadonlySet<string>>(new Set());
  const [noAthletes, setNoAthletes] = useState(false);
  const [commentsOff, setCommentsOff] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hasMedia = editId ? (existing.data?.media.length ?? 0) > 0 : photos.length > 0 || !!clip;
  // A clip needs video consent (an explicit Video "yes" in the Consent Centre); photos need photo.
  const isVideo = editId ? (existing.data?.media.some((m) => m.kind === "video") ?? false) : !!clip;
  const eligible = (a: { photoConsent: boolean; videoConsent: boolean }) =>
    isVideo ? a.videoConsent : a.photoConsent;
  const consentText = (a: { photoConsent: boolean; videoConsent: boolean }) =>
    eligible(a)
      ? t(
          isVideo
            ? "mobile.community.compose.videoConsentYes"
            : "mobile.community.compose.consentYes",
        )
      : t(
          isVideo
            ? a.photoConsent
              ? "mobile.community.compose.videoConsentNo"
              : "mobile.community.compose.consentNo"
            : "mobile.community.compose.consentNo",
        );
  const postPaths = useReachableAudiences(home.data?.postPaths);
  const audience = editId ? existing.data?.audience.scopePath : (path ?? postPaths[0]);
  const taggable = useCommunityTaggable(hasMedia ? audience : null);

  const loaded = useRef(false);
  // Editing: the form is blank until the saved post has filled it, so Save waits for that.
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => {
    const p = existing.data;
    if (!editId || !p || loaded.current) return;
    loaded.current = true;
    setHydrated(true);
    setBody(p.body);
    setTagged(new Set(p.taggedAthletes.map((a) => a.id)));
    setNoAthletes(p.noAthletesConfirmed);
    setCommentsOff(p.commentsOff);
  }, [editId, existing.data]);

  const limits = home.data?.limits;
  const maxPhotos = kind === "story" ? 1 : (limits?.images ?? 10);

  const addPhoto = async () => {
    try {
      const f = await pickFile();
      if (!f) return;
      // Photos or one clip, never both.
      setClip(null);
      setPhotos((xs) => (kind === "story" ? [f] : [...xs, f].slice(0, maxPhotos)));
    } catch (e) {
      toastFailure(toast, t("mobile.feedback.wentWrong"), e);
    }
  };

  const addLibraryPhoto = (f: FileDraft, libraryId: string) => {
    setClip(null);
    setPhotos((xs) => (kind === "story" ? [f] : [...xs, f].slice(0, maxPhotos)));
    setFromLibrary((m) => new Map(m).set(libraryId, f.url ?? ""));
  };
  const removePhoto = (i: number) => setPhotos((xs) => xs.filter((_, j) => j !== i));

  const addClip = async () => {
    try {
      const f = await pickClip(limits?.clipSeconds ?? 60);
      if (!f) return;
      setPhotos([]);
      setClip(f);
    } catch (e) {
      toastFailure(toast, t("mobile.feedback.wentWrong"), e);
    }
  };

  const toggleTag = (id: string) =>
    setTagged((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // The marked athletes the picture can't show: no family yes for this kind of media (ACA-3280).
  const blocked = hasMedia
    ? (taggable.data ?? []).filter((a) => tagged.has(a.athleteId) && !eligible(a))
    : [];
  const needsNoAthletes = hasMedia && tagged.size === 0;
  const storyOk = kind !== "story" || photos.length + (clip ? 1 : 0) === 1;
  const ready =
    storyOk &&
    (body.trim().length > 0 || hasMedia) &&
    (!needsNoAthletes || noAthletes) &&
    blocked.length === 0 &&
    (!editId || hydrated) &&
    !(create.isPending || update.isPending);

  const fail = (e: unknown) => {
    setError(errorText(t, e));
    toastFailure(toast, t("mobile.feedback.wentWrong"), e);
  };

  const submit = () =>
    guard(() => {
      setError(null);
      const common = {
        ...(body.trim() ? { body: body.trim() } : {}),
        taggedAthleteIds: [...tagged] as Id<"athlete">[],
        noAthletesConfirmed: needsNoAthletes ? noAthletes : false,
        commentsOff,
      };
      if (editId) {
        update
          .mutateAsync({ postId: editId, ...common })
          .then(() => {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
            toast.show({ label: t("mobile.community.compose.saved") });
            router.back();
          })
          .catch(fail);
        return;
      }
      if (!audience) return;
      create
        .mutateAsync({
          kind,
          scopePath: audience,
          ...(clip ? { clip } : { photos }),
          ...common,
        })
        .then((p) => {
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
          playCommunitySound("postSent");
          track("community_post_created", {
            kind,
            audience: p.audience.kind,
            media: clip ? "video" : photos.length ? "photo" : "none",
            held: p.state === "held",
          });
          toast.show({
            label:
              p.state === "held"
                ? t("mobile.community.compose.held")
                : t("mobile.community.compose.posted"),
          });
          router.back();
        })
        .catch(fail);
    });

  const busy = create.isPending || update.isPending;

  // The sheet opens on a quiet pool of the academy accent (the glow).
  return (
    <FormScreen glow={{ height: 200, testID: "community.compose.glow" }}>
      <Title>
        {editId
          ? t("mobile.community.compose.editTitle")
          : kind === "story"
            ? t("mobile.community.compose.storyTitle")
            : t("mobile.community.compose.title")}
      </Title>
      <QueryState query={home} title={t("mobile.queryState.title.community")}>
        {(h) =>
          editId && !hydrated ? (
            <QueryPending query={existing} title={t("mobile.queryState.title.post")} />
          ) : (
            <View className="gap-5">
              {!editId ? (
                <View className="flex-row gap-2" accessibilityRole="tablist">
                  <FilterChip
                    label={t("mobile.community.compose.kindPost")}
                    selected={kind === "post"}
                    onPress={() => setKind("post")}
                  />
                  <FilterChip
                    label={t("mobile.community.compose.kindStory")}
                    selected={kind === "story"}
                    onPress={() => {
                      setKind("story");
                      setPhotos((xs) => xs.slice(0, 1));
                    }}
                  />
                </View>
              ) : null}
              {kind === "story" && !editId ? (
                <Text className="font-body text-sm text-muted">
                  {t("mobile.community.compose.storyNote")}
                </Text>
              ) : null}
              {!editId ? (
                <AudiencePicker
                  paths={postPaths}
                  value={audience ?? null}
                  onChange={(p) => {
                    setPath(p);
                    setTagged(new Set());
                  }}
                />
              ) : null}
              <FormField
                label={t("mobile.community.compose.bodyLabel")}
                hideLabel
                multiline
                rows={5}
                testID="community.compose.body"
                value={body}
                onChangeText={setBody}
                placeholder={t("mobile.community.compose.placeholder")}
                inputClassName="font-body"
                inputProps={{ maxLength: h.limits.postChars }}
              />

              {!editId ? (
                <View className="gap-2">
                  <Eyebrow className="px-1">{t("mobile.community.compose.photos")}</Eyebrow>
                  {canLibrary && !clip ? (
                    <View className="flex-row gap-2" accessibilityRole="tablist">
                      <FilterChip
                        testID="community.compose.source.recent"
                        label={t("mobile.community.compose.library.recent")}
                        selected={source === "recent"}
                        onPress={() => setSource("recent")}
                      />
                      <FilterChip
                        testID="community.compose.source.library"
                        label={t("mobile.community.compose.library.academy")}
                        selected={source === "library"}
                        onPress={() => setSource("library")}
                      />
                    </View>
                  ) : null}
                  <View className="flex-row flex-wrap gap-2">
                    {photos.map((f, i) => (
                      <View key={`${f.url}-${i}`} className="size-24 overflow-hidden rounded-md">
                        <Image
                          source={{ uri: f.url ?? undefined }}
                          contentFit="cover"
                          className="size-full"
                          accessibilityLabel={t("mobile.community.media.photoOf", {
                            n: i + 1,
                            total: photos.length,
                          })}
                        />
                        <Button
                          isIconOnly
                          variant="ghost"
                          testID={`community.compose.photo.${i}.remove`}
                          accessibilityLabel={t("mobile.community.compose.removePhoto", {
                            n: i + 1,
                          })}
                          hitSlop={6}
                          onPress={() => removePhoto(i)}
                          className="absolute end-1 top-1 size-8 min-h-8 min-w-8 rounded-full"
                          background={<Button.Background className="rounded-full bg-black/60" />}
                        >
                          <Icon as={X} size={16} rawColor="white" />
                        </Button>
                      </View>
                    ))}
                    {clip ? (
                      <View
                        testID="community.compose.clip"
                        className="size-24 items-center justify-center gap-1 rounded-md bg-surface-secondary"
                      >
                        <Icon as={Clapperboard} size={22} color="muted" />
                        <Text className="px-1 font-body text-xs text-muted" numberOfLines={1}>
                          {t("mobile.community.compose.clipChosen")}
                        </Text>
                        <Button
                          isIconOnly
                          variant="ghost"
                          testID="community.compose.clip.remove"
                          accessibilityLabel={t("mobile.community.compose.removeClip")}
                          hitSlop={6}
                          onPress={() => setClip(null)}
                          className="absolute end-1 top-1 size-8 min-h-8 min-w-8 rounded-full"
                          background={<Button.Background className="rounded-full bg-black/60" />}
                        >
                          <Icon as={X} size={16} rawColor="white" />
                        </Button>
                      </View>
                    ) : null}
                    {h.video && !clip && !(canLibrary && source === "library") ? (
                      <PressableScale
                        testID="community.compose.addClip"
                        accessibilityRole="button"
                        accessibilityLabel={t("mobile.community.compose.addClip", {
                          seconds: h.limits.clipSeconds,
                        })}
                        onPress={() => void addClip()}
                        className="size-24 items-center justify-center gap-1 rounded-md border border-dashed border-border bg-surface"
                      >
                        <Icon as={Clapperboard} size={22} color="muted" />
                        <Text className="px-1 text-center font-body text-xs text-muted">
                          {t("mobile.community.compose.addClip", { seconds: h.limits.clipSeconds })}
                        </Text>
                      </PressableScale>
                    ) : null}
                    {photos.length < maxPhotos && !clip && !(canLibrary && source === "library") ? (
                      <PressableScale
                        testID="community.compose.addPhoto"
                        accessibilityRole="button"
                        accessibilityLabel={t("mobile.community.compose.addPhoto")}
                        onPress={() => void addPhoto()}
                        className="size-24 items-center justify-center gap-1 rounded-md border border-dashed border-border bg-surface"
                      >
                        <Icon as={ImagePlus} size={22} color="muted" />
                        <Text className="font-body text-xs text-muted">
                          {t("mobile.community.compose.addPhoto")}
                        </Text>
                      </PressableScale>
                    ) : null}
                  </View>
                  {canLibrary && !clip && source === "library" ? (
                    <LibraryPicker
                      chosenIds={
                        new Set(
                          [...fromLibrary]
                            .filter(([, url]) => photos.some((f) => f.url === url))
                            .map(([id]) => id),
                        )
                      }
                      disabled={busy || (kind === "post" && photos.length >= maxPhotos)}
                      onPick={addLibraryPhoto}
                    />
                  ) : null}
                </View>
              ) : null}

              {hasMedia ? (
                <View className="gap-2">
                  <Eyebrow className="px-1">{t("mobile.community.compose.tag")}</Eyebrow>
                  <Text className="px-1 font-body text-xs text-muted">
                    {t("mobile.community.compose.inItNote")}
                  </Text>
                  {kind === "story" ? (
                    <Notice
                      tone="success"
                      icon={ImageIcon}
                      compact
                      role="none"
                      title={t("mobile.community.compose.consentTitle")}
                      testID="community.compose.consentNote"
                    >
                      {t("mobile.community.compose.consentNote")}
                    </Notice>
                  ) : null}
                  <QueryState query={taggable} title={t("mobile.queryState.title.community")}>
                    {(list) =>
                      list.length === 0 ? (
                        <Text className="px-1 font-body text-sm text-muted">
                          {t("mobile.community.compose.tagNone")}
                        </Text>
                      ) : (
                        <View className="overflow-hidden rounded-md border border-border bg-surface">
                          {list.map((a, i) => {
                            const on = tagged.has(a.athleteId);
                            return (
                              <SwitchRow
                                key={a.athleteId}
                                variant="plain"
                                testID={`community.compose.tag.${a.athleteId}`}
                                title={memberText(a.name)}
                                description={consentText(a)}
                                selected={on}
                                onSelectedChange={() => toggleTag(a.athleteId)}
                                onRowPress={() => {
                                  void Haptics.selectionAsync();
                                  toggleTag(a.athleteId);
                                }}
                                accessibilityLabel={a.name}
                                rowAccessibilityLabel={`${a.name}. ${consentText(a)}`}
                                className={`px-4 py-3 ${i ? "border-t border-border" : ""}`}
                                titleClassName="font-body-semibold text-base text-foreground"
                                descriptionClassName="font-body text-xs text-muted"
                              />
                            );
                          })}
                        </View>
                      )
                    }
                  </QueryState>
                  {blocked.map((a) => (
                    <Notice
                      key={a.athleteId}
                      tone="danger"
                      icon={TriangleAlert}
                      compact
                      role="alert"
                      liveRegion="polite"
                      testID={`community.compose.blocked.${a.athleteId}`}
                    >
                      {t(
                        isVideo
                          ? "mobile.community.compose.inItBlockedVideo"
                          : "mobile.community.compose.inItBlocked",
                        { name: memberText(a.name) },
                      )}
                    </Notice>
                  ))}
                  {needsNoAthletes ? (
                    <ToggleRow
                      testID="community.compose.noAthletes"
                      label={t("mobile.community.compose.noAthletes")}
                      hint={t("mobile.community.compose.noAthletesHint")}
                      value={noAthletes}
                      onChange={setNoAthletes}
                    />
                  ) : null}
                </View>
              ) : null}

              {kind === "post" ? (
                <ToggleRow
                  testID="community.compose.commentsOff"
                  label={t("mobile.community.compose.commentsOff")}
                  value={commentsOff}
                  onChange={setCommentsOff}
                />
              ) : null}

              {h.postsHeld && !editId ? (
                <HeldNote>{t("mobile.community.compose.heldNote")}</HeldNote>
              ) : null}
              {error ? (
                <Text accessibilityRole="alert" className="font-body-semibold text-sm text-danger">
                  {error}
                </Text>
              ) : null}
              <BusyButton
                busy={busy}
                size="lg"
                isDisabled={!ready || busy || !online}
                testID="community.compose.submit"
                accessibilityLabel={
                  editId
                    ? t("mobile.community.compose.save")
                    : kind === "story"
                      ? t("mobile.community.compose.shareStory")
                      : t("mobile.community.compose.post")
                }
                onPress={submit}
              >
                <Button.Label className="font-body-semibold">
                  {editId
                    ? t("mobile.community.compose.save")
                    : kind === "story"
                      ? t("mobile.community.compose.shareStory")
                      : t("mobile.community.compose.post")}
                </Button.Label>
              </BusyButton>
              {!online ? (
                <Text
                  testID="community.compose.offline"
                  className="px-1 font-body text-sm text-muted"
                >
                  {t("mobile.offline.needsConnection")}
                </Text>
              ) : null}
            </View>
          )
        }
      </QueryState>
    </FormScreen>
  );
}

/** "Waiting for approval": an under-18 author's (or a pre-moderated academy's) posts wait for a moderator. */
function HeldNote({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  return (
    <Notice
      tone="warning"
      icon={ShieldCheck}
      compact
      bordered={false}
      role="none"
      accessible={false}
      className="items-start"
      header={<Pill label={t("mobile.community.hold.chip")} tone="warning" />}
      testID="community.compose.heldNote"
    >
      <Text className="font-body text-sm text-warning-soft-foreground">{children}</Text>
    </Notice>
  );
}
