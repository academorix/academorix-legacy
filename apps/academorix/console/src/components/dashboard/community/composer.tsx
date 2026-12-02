import type { CommunityPostView, FileRef } from "@academorix/api";
import { useCommunityTaggable, useCreatePost, useUpdatePost } from "@academorix/api/react";
import { useTrack } from "@academorix/analytics/react";
import { COMMUNITY_POSTER_TITLE_CHARS, type Id } from "@academorix/domain";
import { Checkbox, Description, Input, Label, Switch, TextArea, TextField } from "@heroui/react";
import { useMemo, useState } from "react";

import { EligibilityChip, errorSentence, notify } from "@/components/platform";
import { FileDropzone } from "@/components/platform/files/file-dropzone";
import { useT } from "@/components/i18n/i18n";

import { OverlayForm, OverlaySheet, ResourceDrawer } from "../drawer";
import { EnumCombobox } from "../pickers";
import { ViewSegment } from "../layout";
import { RowsSkeleton } from "../ui";
import { useAudienceInfo, useCommunity, useReachableAudiences, type ComposerMode } from "./kit";
import { SharedEmbed } from "./media";

/*
 * The composer: a post or a story (one photo, gone after 24 hours), a share inside the academy, or
 * an edit of my own post's words, tags and comments setting. The audience is limited to the places
 * the server lets me post to (`home.postPaths`). A child appears in a photo only with photo consent:
 * an athlete without it can't be ticked (the server says so per athlete and refuses anyway).
 */

export function ComposerSheet({
  mode,
  onClose,
}: {
  mode: ComposerMode | null;
  onClose: () => void;
}) {
  const t = useT();
  return (
    <OverlaySheet
      ariaLabel={t("console.community.compose.title")}
      isOpen={mode !== null}
      size="md"
      onOpenChange={(o) => !o && onClose()}
    >
      {mode ? <ComposerBody key={mode.type} mode={mode} onClose={onClose} /> : null}
    </OverlaySheet>
  );
}

function ComposerBody({ mode, onClose }: { mode: ComposerMode; onClose: () => void }) {
  const t = useT();
  const track = useTrack();
  const { home, guard } = useCommunity();
  const info = useAudienceInfo();
  const create = useCreatePost();
  const update = useUpdatePost();

  const editing = mode.type === "edit" ? mode.post : null;
  const sharing = mode.type === "share" ? mode.post : null;
  const [kind, setKind] = useState<"post" | "story">(
    mode.type === "create" && mode.kind === "story" ? "story" : "post",
  );
  // A space's "Post to …" starts on that space; the member may still choose another.
  const [path, setPath] = useState<string | null>(
    mode.type === "create" ? (mode.scopePath ?? null) : null,
  );
  const [body, setBody] = useState(editing?.body ?? "");
  const [poster, setPoster] = useState(editing?.posterTitle ?? "");
  const [photos, setPhotos] = useState<FileRef[]>([]);
  // Editing a post with a clip: tagging needs video consent (an explicit Video "yes" in the
  // Consent Centre). New posts from the console carry photos only.
  const isVideo = editing?.media.some((m) => m.kind === "video") ?? false;
  const [uploading, setUploading] = useState(false);
  const [tagged, setTagged] = useState<ReadonlySet<string>>(
    new Set(editing?.taggedAthletes.map((a) => a.id) ?? []),
  );
  const [noAthletes, setNoAthletes] = useState(editing?.noAthletesConfirmed ?? false);
  const [commentsOff, setCommentsOff] = useState(editing?.commentsOff ?? false);
  const [shown, setShown] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reachable = useReachableAudiences(home.postPaths);
  const audience = editing?.audience.scopePath ?? path ?? reachable[0] ?? null;
  const hasMedia = editing ? editing.media.length > 0 : photos.length > 0;
  const taggable = useCommunityTaggable(hasMedia && !sharing ? audience : null);
  const busy = create.isPending || update.isPending;
  const maxPhotos = kind === "story" ? 1 : home.limits.images;
  // A poster headline (ACA-881): staff posts only, never a story or a share; the server checks it.
  const showPoster =
    home.actorKind === "staff" &&
    !sharing &&
    (editing ? editing.kind === "post" && !editing.sharedPost : kind === "post");

  const needsNoAthletes = hasMedia && tagged.size === 0;
  const problem =
    !editing && !sharing && kind === "story" && photos.length !== 1
      ? t("console.community.compose.storyNeedsPhoto")
      : !sharing && !body.trim() && !hasMedia
        ? t("console.community.compose.needSomething")
        : needsNoAthletes && !noAthletes
          ? t("console.community.compose.needNoAthletes")
          : !audience
            ? t("console.community.compose.noAudience")
            : null;

  const options = useMemo(
    () =>
      reachable.map((p) => {
        const a = info(p);
        return { id: p, label: a.name, ...(a.level ? { description: a.level } : {}) };
      }),
    [reachable, info],
  );

  const toggle = (id: string) =>
    setTagged((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const fail = (e: unknown) => {
    const msg = errorSentence(e);
    setError(msg);
    notify.danger(msg);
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
      if (editing) {
        update
          .mutateAsync({
            postId: editing.id,
            ...common,
            ...(showPoster ? { posterTitle: poster.trim() } : {}),
          })
          .then(() => {
            notify.success(t("console.community.compose.saved"));
            onClose();
          })
          .catch(fail);
        return;
      }
      if (!audience) return;
      create
        .mutateAsync({
          kind: sharing ? "post" : kind,
          scopePath: audience,
          ...(sharing
            ? {
                sharedPostId: sharing.id,
                ...(body.trim() ? { body: body.trim() } : {}),
                commentsOff,
              }
            : {
                ...(photos.length ? { photos } : {}),
                ...common,
                ...(showPoster && poster.trim() ? { posterTitle: poster.trim() } : {}),
              }),
        })
        .then((p) => {
          track("community_post_created", {
            kind: sharing ? "share" : kind,
            audience: p.audience.kind,
            media: photos.length ? "photo" : "none",
            held: p.state === "held",
          });
          notify.success(
            p.state === "held"
              ? t("console.community.compose.held")
              : t("console.community.compose.posted"),
          );
          onClose();
        })
        .catch(fail);
    });

  const id = "community-composer";
  const title = editing
    ? t("console.community.compose.editTitle")
    : sharing
      ? t("console.community.share.title")
      : kind === "story"
        ? t("console.community.compose.storyTitle")
        : t("console.community.compose.title");
  return (
    <ResourceDrawer
      primary={{
        label: editing
          ? t("console.community.compose.save")
          : sharing
            ? t("console.community.share.submit")
            : kind === "story"
              ? t("console.community.compose.shareStory")
              : t("console.community.compose.post"),
        form: id,
        isPending: busy,
        isDisabled: uploading,
      }}
      subtitle={home.postsHeld && !editing ? t("console.community.compose.heldNote") : undefined}
      title={title}
    >
      <OverlayForm
        id={id}
        isDirty={(body.trim().length > 0 || photos.length > 0 || poster.trim().length > 0) && !busy}
        onSubmit={() => {
          setShown(true);
          if (problem) return;
          submit();
        }}
      >
        <div className="space-y-5">
          {mode.type === "create" ? (
            <ViewSegment
              ariaLabel={t("console.community.compose.kindLabel")}
              options={[
                { id: "post", label: t("console.community.compose.kindPost") },
                { id: "story", label: t("console.community.compose.kindStory") },
              ]}
              value={kind}
              onChange={(k) => {
                setKind(k);
                if (k === "story") setPhotos((xs) => xs.slice(0, 1));
              }}
            />
          ) : null}
          {mode.type === "create" && kind === "story" ? (
            <p className="type-small text-muted">{t("console.community.compose.storyNote")}</p>
          ) : null}
          {!editing ? (
            <EnumCombobox
              isRequired
              description={sharing ? t("console.community.share.audienceHint") : undefined}
              label={t("console.community.compose.audience")}
              options={options}
              value={audience}
              onChange={(p) => {
                setPath(p);
                setTagged(new Set());
              }}
            />
          ) : null}
          {sharing ? <SharedEmbed post={toShared(sharing)} /> : null}
          {showPoster ? (
            <TextField className="w-full" value={poster} onChange={setPoster}>
              <Label>{t("console.community.compose.poster")}</Label>
              <Input maxLength={COMMUNITY_POSTER_TITLE_CHARS} />
              <Description>
                {t("console.community.compose.posterHint", {
                  count: COMMUNITY_POSTER_TITLE_CHARS,
                })}
              </Description>
            </TextField>
          ) : null}
          <div className="space-y-1">
            <Label htmlFor="community-body">
              {sharing
                ? t("console.community.share.note")
                : t("console.community.compose.bodyLabel")}
            </Label>
            <TextArea
              className="w-full"
              id="community-body"
              maxLength={home.limits.postChars}
              placeholder={t("console.community.compose.placeholder")}
              rows={5}
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
          </div>
          {!editing && !sharing ? (
            <FileDropzone
              multiple
              accept={["image/*"]}
              description={t("console.community.compose.photosHint", { count: maxPhotos })}
              label={t("console.community.compose.photos")}
              maxFiles={maxPhotos}
              purpose="community_media"
              value={photos}
              onBusyChange={setUploading}
              onChange={setPhotos}
            />
          ) : null}
          {hasMedia && !sharing ? (
            <fieldset className="space-y-2">
              <legend className="type-label text-muted">
                {t("console.community.compose.tag")}
              </legend>
              <p className="type-small text-muted">{t("console.community.compose.tagNote")}</p>
              {taggable.isPending ? <RowsSkeleton rows={3} /> : null}
              {taggable.data?.length === 0 ? (
                <p className="type-small text-muted">{t("console.community.compose.tagNone")}</p>
              ) : null}
              <ul className="divide-y divide-separator rounded-surface border border-separator">
                {taggable.data?.map((a) => (
                  <li key={a.athleteId} className="flex items-center gap-3 px-3 py-2">
                    <Checkbox
                      isDisabled={!(isVideo ? a.videoConsent : a.photoConsent)}
                      isSelected={tagged.has(a.athleteId)}
                      onChange={() => toggle(a.athleteId)}
                    >
                      <Checkbox.Content>
                        <Checkbox.Control>
                          <Checkbox.Indicator />
                        </Checkbox.Control>
                        <Label>
                          <bdi>{a.name}</bdi>
                        </Label>
                        {!(isVideo ? a.videoConsent : a.photoConsent) ? (
                          <Description>
                            {t(
                              isVideo && a.photoConsent
                                ? "console.community.compose.videoConsentNo"
                                : "console.community.compose.consentNo",
                            )}
                          </Description>
                        ) : null}
                      </Checkbox.Content>
                    </Checkbox>
                    <span className="ms-auto">
                      <EligibilityChip
                        label={
                          (isVideo ? a.videoConsent : a.photoConsent)
                            ? t(
                                isVideo
                                  ? "console.community.compose.videoConsentYes"
                                  : "console.community.compose.consentYes",
                              )
                            : t(
                                isVideo && a.photoConsent
                                  ? "console.community.compose.videoConsentShort"
                                  : "console.community.compose.consentShort",
                              )
                        }
                        status={
                          (isVideo ? a.videoConsent : a.photoConsent) ? "eligible" : "ineligible"
                        }
                      />
                    </span>
                  </li>
                ))}
              </ul>
              {needsNoAthletes ? (
                <Checkbox isSelected={noAthletes} onChange={setNoAthletes}>
                  <Checkbox.Content>
                    <Checkbox.Control>
                      <Checkbox.Indicator />
                    </Checkbox.Control>
                    <Label>{t("console.community.compose.noAthletes")}</Label>
                    <Description>{t("console.community.compose.noAthletesHint")}</Description>
                  </Checkbox.Content>
                </Checkbox>
              ) : null}
            </fieldset>
          ) : null}
          {kind === "post" || editing || sharing ? (
            <Switch isSelected={commentsOff} onChange={setCommentsOff}>
              <Switch.Content>
                <Switch.Control>
                  <Switch.Thumb />
                </Switch.Control>
                <Label>{t("console.community.compose.commentsOff")}</Label>
              </Switch.Content>
            </Switch>
          ) : null}
          {shown && problem ? (
            <p className="type-small text-danger" role="alert">
              {problem}
            </p>
          ) : null}
          {error ? (
            <p className="type-small text-danger" role="alert">
              {error}
            </p>
          ) : null}
        </div>
      </OverlayForm>
    </ResourceDrawer>
  );
}

/** A post as the shared-embed shape (the original, as the member sees it). */
function toShared(p: CommunityPostView) {
  return {
    id: p.id,
    available: true,
    author: p.author,
    body: p.body,
    media: p.media,
    audience: p.audience,
    createdAt: p.createdAt,
  };
}
