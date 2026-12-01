import type { CommunityPostView, CommunityStoryGroup } from "@academorix/api";
import { useCommunityStories, useViewStory } from "@academorix/api/react";
import { initialOf } from "@academorix/ui/web";
import { ChevronLeft, ChevronRight, Xmark } from "@gravity-ui/icons";
import { Button, Modal } from "@heroui/react";
import { clsx } from "clsx";
import { useEffect, useRef, useState } from "react";

import { useI18n, useT } from "@/components/i18n/i18n";

import { formatDateTime } from "../format";
import { MediaGrid } from "./media";
import { Author, useAudienceInfo, useCommunityOn } from "./kit";
import { Mark } from "@/components/platform/mark";

/*
 * The story strip: one tile per audience with unseen stories first. A click opens a simple viewer
 * (previous / next, no auto-advance) and marks each story seen as it is shown. Stories are gone after
 * 24 hours; the author alone sees how many members saw one (never who).
 */

export function StoryStrip() {
  const t = useT();
  const q = useCommunityStories(useCommunityOn());
  const info = useAudienceInfo();
  const [open, setOpen] = useState<CommunityStoryGroup | null>(null);
  const groups = q.data ?? [];
  if (groups.length === 0) return null;
  return (
    <>
      <ul
        aria-label={t("console.community.story.strip")}
        className="flex gap-3 overflow-x-auto pb-1 [scrollbar-width:none]"
      >
        {groups.map((g) => (
          <li key={g.audience.scopePath} className="shrink-0">
            <button
              aria-label={
                g.unseen > 0
                  ? t("console.community.story.openNew", {
                      audience: g.audience.label,
                      count: g.unseen,
                    })
                  : t("console.community.story.openSeen", { audience: g.audience.label })
              }
              className="flex w-20 flex-col items-center gap-1 rounded-control p-1 hover:bg-surface-row-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
              type="button"
              onClick={() => setOpen(g)}
            >
              <span
                className={clsx(
                  "grid size-14 place-items-center rounded-full border-2 bg-surface-secondary font-semibold",
                  g.unseen > 0 ? "border-accent" : "border-separator text-muted",
                )}
              >
                <span aria-hidden>{initialOf(g.audience.label)}</span>
              </span>
              <span className="type-small line-clamp-1 w-full text-center">
                <bdi>{g.audience.label}</bdi>
              </span>
              <span className="type-small text-muted">{info(g.audience.scopePath).level}</span>
            </button>
          </li>
        ))}
      </ul>
      {open ? <StoryViewer group={open} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

function StoryViewer({ group, onClose }: { group: CommunityStoryGroup; onClose: () => void }) {
  const t = useT();
  const { dir } = useI18n();
  const view = useViewStory();
  const stories = group.stories;
  const firstUnseen = Math.max(
    0,
    stories.findIndex((s) => !s.seen),
  );
  const [i, setI] = useState(firstUnseen);
  const story: CommunityPostView | undefined = stories[i];
  const marked = useRef(new Set<string>());
  const { mutate } = view;
  useEffect(() => {
    if (!story || story.seen || marked.current.has(story.id)) return;
    marked.current.add(story.id);
    mutate({ postId: story.id });
  }, [story, mutate]);

  const go = (next: number) => {
    if (next < 0 || next >= stories.length) return;
    setI(next);
  };
  return (
    <Modal.Backdrop isOpen onOpenChange={(o) => !o && onClose()}>
      <Modal.Container size="md">
        <Modal.Dialog
          aria-label={t("console.community.story.dialog", { audience: group.audience.label })}
        >
          <div
            className="flex min-h-0 flex-col"
            onKeyDownCapture={(e) => {
              const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
              if (step) go(i + (dir === "rtl" ? -step : step));
            }}
          >
            <Modal.Header className="gap-2">
              <div className="flex w-full items-center gap-3">
                <div aria-hidden className="flex flex-1 gap-1">
                  {stories.map((s, n) => (
                    <Mark
                      key={s.id}
                      className={clsx("h-1 flex-1", n <= i ? "bg-accent" : "bg-separator")}
                    />
                  ))}
                </div>
                <span className="type-small shrink-0 text-muted tabular-nums">
                  {t("console.community.story.position", { n: i + 1, total: stories.length })}
                </span>
                <Button
                  isIconOnly
                  aria-label={t("console.community.close")}
                  size="sm"
                  variant="ghost"
                  onPress={onClose}
                >
                  <Xmark aria-hidden className="size-4" />
                </Button>
              </div>
            </Modal.Header>
            <Modal.Body>
              {story ? (
                <div className="space-y-3">
                  <Author author={story.author} />
                  <p className="type-small text-muted">{formatDateTime(story.createdAt)}</p>
                  <MediaGrid media={story.media} />
                  {story.body ? (
                    <p className="whitespace-pre-wrap [overflow-wrap:anywhere]" dir="auto">
                      {story.body}
                    </p>
                  ) : null}
                  {story.viewCount !== null ? (
                    <p className="type-small text-muted">
                      {t("console.community.story.views", { count: story.viewCount })}
                    </p>
                  ) : null}
                </div>
              ) : (
                <p className="text-muted">{t("console.community.story.gone")}</p>
              )}
            </Modal.Body>
            <Modal.Footer className="justify-between">
              <Button
                aria-label={t("console.community.story.previous")}
                isDisabled={i === 0}
                size="sm"
                variant="secondary"
                onPress={() => go(i - 1)}
              >
                <ChevronLeft aria-hidden className="size-4 rtl:-scale-x-100" />
                {t("console.community.story.previous")}
              </Button>
              <Button
                aria-label={t("console.community.story.next")}
                isDisabled={i >= stories.length - 1}
                size="sm"
                variant="secondary"
                onPress={() => go(i + 1)}
              >
                {t("console.community.story.next")}
                <ChevronRight aria-hidden className="size-4 rtl:-scale-x-100" />
              </Button>
            </Modal.Footer>
          </div>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}
