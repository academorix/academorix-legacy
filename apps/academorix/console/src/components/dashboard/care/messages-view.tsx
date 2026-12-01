/**
 * The console's messages screen (M10, /messages): the staff inbox, threads, the composer and, after
 * messaging was off, the notice of the replies that arrived meanwhile (ACA-2889 follow-up).
 */
import type {
  FileRef,
  MessageContact,
  MessageView,
  ThreadDetail,
  ThreadSummary,
} from "@academorix/api";
import {
  useEditMessage,
  useFileUpload,
  useMessageContacts,
  useMessageInbox,
  useMe,
  useMessageSearch,
  useMessageThread,
  useMuteThread,
  useReportMessage,
  useSendBroadcast,
  useSendMessage,
  useStartGroup,
  useStartThread,
  useThreadPresence,
  useThreadPreview,
  useThreadTyping,
} from "@academorix/api/react";
import { MAX_MESSAGE_LENGTH, type Id } from "@academorix/domain";
import {
  ArrowRight,
  Bell,
  BellSlash,
  ChevronLeft,
  CircleFill,
  Ellipsis,
  Eye,
  Flag,
  Lock,
  Megaphone,
  Microphone,
  Paperclip,
  Person,
  Persons,
  Plus,
  ShieldCheck,
  Xmark,
} from "@gravity-ui/icons";
import { Button, Chip, Description, Dropdown, Label, SearchField } from "@heroui/react";
import { InlineDisclosure } from "@/components/platform/disclosure-section";
import { EmptyState } from "@/components/platform/empty-state";
import { FileDropzone } from "@/components/platform/files/file-dropzone";
import { errorSentence, notify } from "@/components/platform/notify";
import { PageState } from "@/components/platform/page-states";
import { SelectedMark } from "@/components/platform/selected-mark";
import { RichTextEditor } from "@/components/platform/rich-text";
import { clsx } from "clsx";
import { useEffect, useRef, useState } from "react";

import { useAssistantContext } from "../assistant";
import { useNavigate, useSearchParams } from "react-router";

import { formatDate, formatTime } from "@/components/dashboard/format";
import { useI18n, useT } from "@/components/i18n/i18n";

import { Bound, NotePrompt } from "../commerce/kit";
import { useMediaQuery } from "../crud";
import { OverlayForm, OverlaySheet, ResourceDrawer } from "../drawer";
import { PageShell, PageTabs, ViewSwitcher } from "../layout";
import { StaffAvatar } from "../staff-avatar";
import {
  ComposerMode,
  MessageMenu,
  ReactionChips,
  ReplyQuoteLine,
  ThreadListActions,
  useToggleReaction,
} from "./message-actions";
import {
  canActOn,
  canSaveEdit,
  type ComposerModeValue,
  composerRequest,
  reactionToggle,
  replyClearsComposer,
} from "./message-actions-model";
import { DeliveryTicks, LinkCard, MessageAttachments, MessageBubble } from "./message-parts";
import {
  avatarRoleOf,
  canSend,
  mentionTargets,
  phonePane,
  selectedThread,
  threadAudience,
  unreadCount,
  whenWords,
} from "./messages-model";
import { Notice } from "@/components/platform";
import { useLatest } from "@/hooks/use-latest";
import { canRecordVoice, VoiceRecorder } from "./voice-recorder";
import { HeldRepliesNotice } from "./held-replies-notice";

/*
 * /messages (M10) — the staff inbox. Threads with families and adult athletes; a guardian is
 * copied automatically on every thread with an athlete under 18. Staff can't delete. A
 * message can be reported to the safeguarding lead. The DSL (restricted `messages.oversee`)
 * gets an "Oversight" view of every thread — each read is logged.
 *
 * Row 2.70: group and team conversations (every member sees every reply), sent / delivered /
 * read ticks, pictures, voice messages and link previews in the bubbles, and who is in a
 * conversation right now (its presence room) on the first rows and in the open thread.
 *
 * R1-60: folders and unread in words; time in words; attachments carry their scan state; a thread
 * with an athlete under 18 says plainly who else sees it, exactly as the server returned its
 * members (the server decides who may post and who may read; this screen shows the answer); the
 * composer is the one rich text editor; on a phone the list and the thread take turns and the
 * composer stays docked under the thread.
 *
 * ACA-2889 follow-up: once messaging is on again after the academy had it off, staff see the page
 * notice "N replies arrived while messaging was off" under the head, with a link to each
 * conversation the held replies went into (held-replies-notice.tsx).
 */

/** Rows that join their thread's presence room: the first screen of the list, no more. */
const PRESENCE_ROWS = 12;

type Folder = "all" | "unread" | "pinned" | "archived";

/** The time in words, in the person's own language. */
function useWhen() {
  const { formatLocale } = useI18n();
  return (iso: string) => whenWords(iso, new Date(), formatLocale);
}

export function MessagesView() {
  const tr = useT();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState("");
  const [scope, setScope] = useState<"mine" | "oversight">("mine");
  const [folder, setFolder] = useState<Folder>("all");
  const [composing, setComposing] = useState(false);
  const [prefill, setPrefill] = useState("");
  const isPhone = !useMediaQuery("(min-width: 768px)");
  const inbox = useMessageInbox({ scope, q, folder: scope === "mine" ? folder : "all" });
  // ?compose=1&to=<name> (the command center's "Send message" on an athlete): open the composer
  // once with the recipient search prefilled, then drop the params.
  const wantsCompose = params.get("compose") === "1";
  const canCompose = inbox.data?.canCompose;
  useEffect(() => {
    if (!wantsCompose || canCompose === undefined) return;
    if (canCompose) {
      setPrefill(params.get("to") ?? "");
      setComposing(true);
    }
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        n.delete("compose");
        n.delete("to");
        return n;
      },
      { replace: true },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per request
  }, [wantsCompose, canCompose]);
  const chosen = params.get("thread");
  const selected = selectedThread(
    isPhone,
    chosen,
    inbox.data?.threads[0]?.id ?? null,
  ) as Id<"thread"> | null;
  const pane = phonePane(isPhone, chosen);
  const open = (id: string) => setParams({ thread: id }, { replace: true });
  const back = () => setParams({}, { replace: true });
  const unread = unreadCount(inbox.data?.unread ?? 0);
  const newMessage = (
    <Button size="sm" variant="secondary" onPress={() => setComposing(true)}>
      <Plus aria-hidden className="size-4" />
      {tr("console.care.care.messages.newMessage")}
    </Button>
  );
  // The empty inbox (MessagesInbox): the brand illustration and, for who may start one, New message.
  const inboxEmpty = {
    illustration: "empty-inbox" as const,
    title: tr("console.care.care.messages.noConversations"),
    why: tr("console.care.care.messages.noConversationsWhy"),
    action: inbox.data?.canCompose ? newMessage : undefined,
  };

  return (
    <PageShell
      // New message is secondary: Send is the thread's one accent action (MessagesInbox).
      actions={inbox.data?.canCompose ? newMessage : undefined}
      // The line under the title, always shown (the canvas header keeps its own `description`
      // for 2xl only); it rides the shell's date-nav slot, as the calendar's does.
      dateNav={
        <span className="type-small min-w-0 truncate text-muted">
          {tr("console.care.care.messages.description")}
        </span>
      }
      pageId="messages"
      title={tr("console.care.care.messages.title")}
      variant="canvas"
      views={
        inbox.data?.canOversee ? (
          <ViewSwitcher
            ariaLabel={tr("console.care.care.messages.whoseThreads")}
            options={[
              { id: "mine", label: tr("console.care.care.messages.myThreads") },
              { id: "oversight", label: tr("console.care.care.messages.oversight") },
            ]}
            value={scope}
            onChange={setScope}
          />
        ) : undefined
      }
    >
      <div className="flex h-full min-h-0 flex-col gap-4">
        {/* Staff only (`canGroup` is the server's "may send" answer); a family is never asked. */}
        <HeldRepliesNotice enabled={inbox.data?.canGroup === true} onOpen={open} />
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 md:grid-cols-[340px_1fr]">
          <aside
            aria-label={tr("console.care.care.messages.conversations")}
            className={clsx(
              "min-h-0 flex-col overflow-hidden rounded-surface border border-border bg-surface",
              pane === "thread" && isPhone ? "hidden" : "flex",
            )}
          >
            <div className="space-y-2 border-b border-border px-3 py-3">
              {/* The list's own search (MessagesInbox): it searches the threads and the messages. */}
              <SearchField
                aria-label={tr("console.care.care.messages.search")}
                value={q}
                onChange={setQ}
              >
                <SearchField.Group className="md:h-8">
                  <SearchField.SearchIcon />
                  <SearchField.Input placeholder={tr("console.care.care.messages.search")} />
                  <SearchField.ClearButton />
                </SearchField.Group>
              </SearchField>
              {scope === "mine" ? (
                <PageTabs<Folder>
                  ariaLabel={tr("console.care.care.messages.folders")}
                  panelClassName="hidden"
                  param={false}
                  tabs={[
                    { id: "all", label: tr("console.care.care.messages.folderAll") },
                    {
                      id: "unread",
                      label: tr("console.care.care.messages.folderUnread"),
                      count: unread > 0 ? unread : null,
                    },
                    { id: "pinned", label: tr("console.care.care.messages.folderPinned") },
                    { id: "archived", label: tr("console.care.care.messages.folderArchived") },
                  ]}
                  value={folder}
                  onChange={setFolder}
                />
              ) : (
                <Notice icon={ShieldCheck} kind="info">
                  {tr("console.care.care.messages.oversightList")}
                </Notice>
              )}
              <p aria-live="polite" className="sr-only">
                {unread > 0
                  ? tr("console.care.care.messages.unreadSummary", { count: unread })
                  : tr("console.care.care.messages.allRead")}
              </p>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {/* Message search hits */}
              {q.trim().length >= 2 ? (
                <MessageSearchHits q={q} onSelect={(id) => open(id)} />
              ) : null}
              <PageState
                count={inbox.data?.threads.length}
                empty={inboxEmpty}
                error={inbox.error}
                isPending={inbox.isPending}
                onRetry={() => void inbox.refetch()}
              >
                <ul>
                  {inbox.data?.threads.map((t, i) => (
                    <ThreadItem
                      key={t.id}
                      active={!isPhone && t.id === selected}
                      live={i < PRESENCE_ROWS && scope === "mine"}
                      t={t}
                      onOpen={() => open(t.id)}
                    />
                  ))}
                </ul>
              </PageState>
            </div>
          </aside>
          <section
            aria-label={tr("console.care.care.messages.conversation")}
            className={clsx(
              "min-h-0 flex-col rounded-surface border border-border bg-surface",
              pane === "list" && isPhone ? "hidden" : "flex",
            )}
          >
            {selected ? (
              <ThreadPane
                canCompose={inbox.data?.canCompose ?? false}
                id={selected}
                onBack={isPhone ? back : undefined}
              />
            ) : (
              <EmptyState
                className="px-4 py-10"
                pictogram="message"
                title={tr("console.care.care.messages.chooseConversation")}
                why={tr("console.care.care.messages.chooseConversationWhy")}
              />
            )}
          </section>
        </div>
      </div>
      <Compose
        broadcastTargets={inbox.data?.broadcastTargets ?? []}
        canGroup={inbox.data?.canGroup ?? false}
        initialQuery={prefill}
        isOpen={composing}
        onDone={(id) => {
          setComposing(false);
          if (id) open(id);
        }}
      />
    </PageShell>
  );
}

function MessageSearchHits({ q, onSelect }: { q: string; onSelect: (id: Id<"thread">) => void }) {
  const tr = useT();
  const when = useWhen();
  const search = useMessageSearch(q);
  if (!search.data || search.data.items.length === 0) return null;
  return (
    <div className="border-b border-border p-3">
      <p className="type-small mb-2 font-medium text-muted">
        {tr("console.care.care.messages.inMessages")}
      </p>
      <ul className="space-y-1">
        {search.data.items.slice(0, 5).map((h) => (
          <li key={`${h.threadId}-${h.messageId}`}>
            <button
              className="block w-full rounded-control px-2 py-1.5 text-start hover:bg-surface-row-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
              type="button"
              onClick={() => onSelect(h.threadId)}
            >
              <p className="truncate font-medium">
                <bdi>{h.senderName}</bdi>
              </p>
              <p className="type-small truncate text-muted">
                {h.snippet} · {when(h.sentAt)}
              </p>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The face of a row: a group, team or announcement is an icon; a conversation is the other person. */
function ThreadFace({ t }: { t: ThreadSummary }) {
  if (t.kind === "broadcast" || t.kind === "team" || t.kind === "group") {
    const Icon = t.kind === "broadcast" ? Megaphone : Persons;
    return (
      <span
        aria-hidden
        className="flex size-9 shrink-0 items-center justify-center rounded-full bg-surface-secondary text-muted"
      >
        <Icon className="size-4" />
      </span>
    );
  }
  // The family side keeps its drawn avatar; a staff member shows their official photo.
  const who = t.members.find((m) => m.kind !== "staff") ?? t.members[0];
  if (!who)
    return <span aria-hidden className="size-9 shrink-0 rounded-full bg-surface-secondary" />;
  return (
    <StaffAvatar
      decorative
      avatar={who.avatar}
      className="size-9"
      name={who.name}
      role={avatarRoleOf(who.kind)}
      seed={who.userId}
      userId={who.userId}
    />
  );
}

function ThreadItem({
  t,
  active,
  live,
  onOpen,
}: {
  t: ThreadSummary;
  active: boolean;
  /** Join the thread's presence room to show "Online" (the first rows only). */
  live: boolean;
  onOpen: () => void;
}) {
  const tr = useT();
  const when = useWhen();
  // An announcement has no other side to be online: its replies go privately.
  const presence = useThreadPresence(t.id, live && t.kind !== "broadcast");
  const online = presence.online.length > 0;
  const kindLabel =
    t.kind === "group"
      ? tr("console.care.care.messages.groupBadge")
      : t.kind === "team"
        ? tr("console.care.care.messages.teamBadge")
        : t.kind === "broadcast"
          ? tr("console.care.care.messages.teamAnnouncement")
          : null;
  return (
    <li className="border-b border-border last:border-b-0">
      <button
        aria-current={active ? "true" : undefined}
        className={clsx(
          "flex w-full items-start gap-3 px-4 py-3 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus",
          active ? "bg-accent-soft" : "hover:bg-surface-row-hover",
        )}
        type="button"
        onClick={onOpen}
      >
        <ThreadFace t={t} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span
              className={clsx(
                "min-w-0 flex-1 truncate",
                t.unread ? "font-semibold" : "font-medium",
              )}
            >
              <bdi>{t.subject}</bdi>
            </span>
            {t.lastMessage ? (
              <span className="type-small shrink-0 text-muted">{when(t.lastMessage.sentAt)}</span>
            ) : null}
          </span>
          <span className="type-small block truncate text-muted">
            {kindLabel ? `${kindLabel} · ` : ""}
            {t.kind === "broadcast" || t.kind === "team"
              ? t.audience?.label
              : t.members.map((m) => m.name).join(", ")}
          </span>
          {t.lastMessage ? (
            <span className="type-small mt-0.5 block truncate">
              <bdi>{t.lastMessage.senderName.split(" ")[0]}</bdi>: {t.lastMessage.preview}
            </span>
          ) : null}
          {online || t.muted || t.unread || t.involvesMinor ? (
            <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {t.involvesMinor ? (
                <Chip size="sm" variant="soft">
                  <ShieldCheck aria-hidden className="size-3" />
                  <Chip.Label>{tr("console.care.care.messages.minorBadge")}</Chip.Label>
                </Chip>
              ) : null}
              {online ? (
                <Chip color="success" size="sm" variant="soft">
                  <CircleFill aria-hidden className="size-2" />
                  <Chip.Label>{tr("console.care.care.messages.online")}</Chip.Label>
                </Chip>
              ) : null}
              {t.muted ? (
                <Chip size="sm" variant="soft">
                  <BellSlash aria-hidden className="size-3" />
                  <Chip.Label>{tr("console.care.care.messages.mutedBadge")}</Chip.Label>
                </Chip>
              ) : null}
              {t.unread ? (
                <Chip color="accent" size="sm" variant="soft">
                  <Chip.Label>
                    {tr("console.care.care.messages.unreadCount", { count: t.unread })}
                  </Chip.Label>
                </Chip>
              ) : null}
            </span>
          ) : null}
        </span>
        <SelectedMark className="mt-0.5" shown={active} />
      </button>
    </li>
  );
}

function ThreadPane({
  id,
  onBack,
  canCompose,
}: {
  id: Id<"thread">;
  onBack?: () => void;
  canCompose: boolean;
}) {
  const tr = useT();
  const q = useMessageThread(id);
  const threadEmpty = {
    title: tr("console.care.care.messages.chooseConversation"),
    why: tr("console.care.care.messages.chooseConversationWhy"),
  };
  return (
    <PageState
      error={q.error}
      isPending={q.isPending}
      empty={threadEmpty}
      onRetry={() => void q.refetch()}
    >
      {q.data ? (
        <Conversation key={q.data.id} canCompose={canCompose} t={q.data} onBack={onBack} />
      ) : null}
    </PageState>
  );
}

/** Mute push / email / SMS for this thread; the conversation itself keeps updating. */
function MuteMenu({ t }: { t: ThreadDetail }) {
  const tr = useT();
  const mute = useMuteThread();
  const run = (until: "8h" | "1w" | "forever" | "off") =>
    mute
      .mutateAsync({ threadId: t.id, until })
      .then((r) =>
        r.muted
          ? notify.success(tr("console.care.care.messages.muted"), {
              description: tr("console.care.care.messages.mutedDescription"),
            })
          : notify.success(tr("console.care.care.messages.unmuted")),
      )
      .catch((e: unknown) => notify.danger(errorSentence(e)));
  if (t.muted)
    return (
      <Button size="sm" variant="ghost" isPending={mute.isPending} onPress={() => void run("off")}>
        <BellSlash aria-hidden className="size-4" />
        {tr("console.care.care.messages.unmute")}
      </Button>
    );
  return (
    <Dropdown>
      <Button size="sm" variant="ghost" isPending={mute.isPending}>
        <Bell aria-hidden className="size-4" />
        {tr("console.care.care.messages.mute")}
      </Button>
      <Dropdown.Popover className="min-w-[200px]" placement="bottom end">
        <Dropdown.Menu
          aria-label={tr("console.care.care.messages.mute")}
          onAction={(k) => void run(k as "8h" | "1w" | "forever")}
        >
          <Dropdown.Item id="8h" textValue={tr("console.care.care.messages.mute8h")}>
            <Label>{tr("console.care.care.messages.mute8h")}</Label>
          </Dropdown.Item>
          <Dropdown.Item id="1w" textValue={tr("console.care.care.messages.mute1w")}>
            <Label>{tr("console.care.care.messages.mute1w")}</Label>
          </Dropdown.Item>
          <Dropdown.Item id="forever" textValue={tr("console.care.care.messages.muteForever")}>
            <Label>{tr("console.care.care.messages.muteForever")}</Label>
          </Dropdown.Item>
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}

/** A list of names in the person's own language ("A, B and C"). */
function useNames() {
  const { formatLocale } = useI18n();
  return (names: readonly string[]) =>
    new Intl.ListFormat(formatLocale, { style: "long", type: "conjunction" }).format(names);
}

/**
 * The guardian who was copied, named, in one green notice: the rule (a guardian is always
 * included when staff message an athlete under 18) is the server's, this only says it. The people
 * list lives in the Members panel.
 */
function CopiedNotice({ names }: { names: readonly string[] }) {
  const tr = useT();
  const list = useNames();
  if (names.length === 0) return null;
  return (
    <Notice icon={ShieldCheck} kind="success">
      <strong className="font-semibold">
        {tr("console.care.care.messages.copiedNoticeTitle", {
          count: names.length,
          names: list(names),
        })}
      </strong>{" "}
      {tr("console.care.care.messages.copiedNoticeBody")}
    </Notice>
  );
}

/** The first word of a name, for a sentence about a person ("Zayd"). */
const firstName = (name: string) => name.split(" ")[0] ?? name;

/**
 * Who is in a thread, as the server returned its members: role, the guardian who was added by the
 * rule (and why they cannot be removed), what to do with each person, then how long it is kept,
 * who else can read it and whether the reader's notifications are on. Nothing is inferred here;
 * the server decided who is in the thread and who may post.
 */
function MembersPanel({
  t,
  myUserId,
  canCompose,
  onClose,
}: {
  t: ThreadDetail;
  myUserId: string | undefined;
  canCompose: boolean;
  onClose: () => void;
}) {
  const tr = useT();
  const navigate = useNavigate();
  const [, setParams] = useSearchParams();
  const audience = threadAudience(t, myUserId);
  const athlete = t.athletes[0];
  const athleteFirst = athlete ? firstName(athlete.name) : null;
  const kept = formatDate(t.retainUntil);
  const messageOwn = (name: string) =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        n.set("compose", "1");
        n.set("to", name);
        return n;
      },
      { replace: true },
    );
  return (
    <aside
      aria-label={tr("console.care.care.messages.membersPanel")}
      className="flex min-h-0 w-full flex-col border-border max-lg:flex-1 lg:w-[380px] lg:shrink-0 lg:border-s"
    >
      <div className="flex items-center gap-2 border-b border-border px-4 py-3">
        <h3 className="type-h4 min-w-0 flex-1 truncate font-semibold">
          {tr("console.care.care.messages.membersPanel")}
        </h3>
        <Chip size="sm" variant="soft">
          <Chip.Label>{audience.people.length}</Chip.Label>
        </Chip>
        <Button
          isIconOnly
          aria-label={tr("console.care.care.messages.membersClose")}
          size="sm"
          variant="ghost"
          onPress={onClose}
        >
          <Xmark aria-hidden className="size-4" />
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <ul>
          {audience.people.map((m) => {
            const own = !t.oversight && canCompose && !m.isMe;
            const record = !t.oversight && athlete && m.kind !== "staff";
            const hasMenu = own || record || m.copied;
            return (
              <li
                key={m.userId}
                className={clsx(
                  "flex items-start gap-3 border-b border-border px-4 py-3",
                  m.copied && "bg-surface-secondary",
                )}
              >
                <StaffAvatar
                  decorative
                  className="size-9"
                  name={m.name}
                  role={avatarRoleOf(m.kind)}
                  seed={m.userId}
                  userId={m.userId}
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="type-small truncate font-semibold">
                    <bdi>{m.name}</bdi>
                  </p>
                  <p className="type-small text-muted">
                    {m.detail}
                    {m.copied ? ` ${tr("console.care.care.messages.copied")}` : ""}
                  </p>
                  {m.copied ? (
                    <>
                      <Chip size="sm" variant="soft">
                        <Lock aria-hidden className="size-3" />
                        <Chip.Label>{tr("console.care.care.messages.addedByRule")}</Chip.Label>
                      </Chip>
                      <p className="type-small text-muted">
                        {athleteFirst
                          ? tr("console.care.care.messages.alwaysNotified", { name: athleteFirst })
                          : tr("console.care.care.messages.alwaysNotifiedGeneric")}
                      </p>
                    </>
                  ) : null}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {m.isMe ? (
                    <span className="type-small text-muted">
                      {tr("console.care.care.messages.you")}
                    </span>
                  ) : null}
                  {t.involvesMinor && m.kind === "athlete" ? (
                    <Chip size="sm" variant="soft">
                      <ShieldCheck aria-hidden className="size-3" />
                      <Chip.Label>{tr("console.care.care.messages.underEighteen")}</Chip.Label>
                    </Chip>
                  ) : null}
                  {hasMenu ? (
                    <Dropdown>
                      <Button
                        isIconOnly
                        aria-label={tr("console.care.care.messages.memberActions", {
                          name: m.name,
                        })}
                        size="sm"
                        variant="ghost"
                      >
                        <Ellipsis aria-hidden className="size-4" />
                      </Button>
                      <Dropdown.Popover
                        className="min-w-[260px] max-w-[320px]"
                        placement="bottom end"
                      >
                        <Dropdown.Menu
                          aria-label={tr("console.care.care.messages.memberActions", {
                            name: m.name,
                          })}
                          disabledKeys={["remove"]}
                          onAction={(k) => {
                            if (k === "record" && athlete)
                              void navigate(`/people/athletes/${athlete.id}`);
                            if (k === "own") messageOwn(m.name);
                          }}
                        >
                          {record && athlete ? (
                            <Dropdown.Item
                              id="record"
                              textValue={tr("console.care.care.messages.openRecord", {
                                name: athleteFirst ?? athlete.name,
                              })}
                            >
                              <Person aria-hidden className="size-4" />
                              <Label>
                                {tr("console.care.care.messages.openRecord", {
                                  name: athleteFirst ?? athlete.name,
                                })}
                              </Label>
                            </Dropdown.Item>
                          ) : null}
                          {own ? (
                            <Dropdown.Item
                              id="own"
                              textValue={tr("console.care.care.messages.messageOwn", {
                                name: firstName(m.name),
                              })}
                            >
                              <Persons aria-hidden className="size-4" />
                              <Label>
                                {tr("console.care.care.messages.messageOwn", {
                                  name: firstName(m.name),
                                })}
                              </Label>
                            </Dropdown.Item>
                          ) : null}
                          {m.copied ? (
                            <Dropdown.Item
                              id="remove"
                              textValue={tr("console.care.care.messages.removeFromConversation")}
                            >
                              <Label>
                                {tr("console.care.care.messages.removeFromConversation")}
                              </Label>
                              <Description>
                                {tr("console.care.care.messages.removeBlocked")}
                              </Description>
                            </Dropdown.Item>
                          ) : null}
                        </Dropdown.Menu>
                      </Dropdown.Popover>
                    </Dropdown>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
        <dl className="space-y-4 px-4 py-4">
          <div className="space-y-1">
            <dt className="type-label uppercase text-muted">
              {tr("console.care.care.messages.keptUntilLabel")}
            </dt>
            <dd className="type-small">
              {tr("console.care.care.messages.keptUntil", { date: kept })}
            </dd>
          </div>
          <div className="space-y-1">
            <dt className="type-label uppercase text-muted">
              {tr("console.care.care.messages.whoElseLabel")}
            </dt>
            <dd className="type-small">{tr("console.care.care.messages.whoElseBody")}</dd>
          </div>
          {t.oversight ? null : (
            <div className="space-y-1">
              <dt className="type-label uppercase text-muted">
                {tr("console.care.care.messages.notificationsLabel")}
              </dt>
              <dd className="type-small">
                {!t.canMute
                  ? tr("console.care.care.messages.notificationsAlways")
                  : t.muted
                    ? tr("console.care.care.messages.notificationsMuted")
                    : tr("console.care.care.messages.notificationsOn")}
              </dd>
            </div>
          )}
        </dl>
      </div>
    </aside>
  );
}

function Conversation({
  t,
  onBack,
  canCompose,
}: {
  t: ThreadDetail;
  onBack?: () => void;
  canCompose: boolean;
}) {
  const tr = useT();
  const names = useNames();
  const me = useMe();
  const [membersOpen, setMembersOpen] = useState(false);
  // The moment this thread was opened: an oversight read is logged with who and when.
  const [openedAt] = useState(() => new Date());
  const send = useSendMessage();
  const edit = useEditMessage();
  const reactions = useToggleReaction();
  const report = useReportMessage();
  // The next send answers a message (a quote) or rewrites the caller's own (the original is kept).
  const [mode, setMode] = useState<ComposerModeValue | null>(null);
  // Members act on messages; an oversight read and a thread they can't post in only read.
  const canAct = canActOn(t);
  const typing = useThreadTyping(t.id);
  // Who else has this conversation open now; an oversight read joins no room.
  const presence = useThreadPresence(t.id, !t.oversight);
  const onlineNames = t.members
    .filter((m) => presence.online.includes(m.userId))
    .map((m) => m.name);
  const [body, setBody] = useState("");
  const [chips, setChips] = useState<string[]>([]);
  const [isEmpty, setIsEmpty] = useState(true);
  // Attachments upload through the files service as they are dropped; only their refs are sent.
  const [files, setFiles] = useState<FileRef[]>([]);
  const [attaching, setAttaching] = useState(false);
  const [uploading, setUploading] = useState(false);
  // MSG-6: a voice message recorded here is uploaded and sent at once; nothing stays in the browser.
  const [recording, setRecording] = useState(false);
  const [sendingVoice, setSendingVoice] = useState(false);
  const voiceUpload = useFileUpload({ purpose: "message" });
  const [reporting, setReporting] = useState<MessageView | null>(null);
  const endRef = useRef<HTMLLIElement | null>(null);
  // Typing is sent at most once per 2 s; the hook switches it off after 4 s of quiet.
  const typedAt = useRef(0);
  const setTypingRef = useLatest(typing.setTyping);

  // The assistant may summarise the thread — never one read through safeguarding oversight.
  useAssistantContext(t.oversight ? null : { kind: "thread", recordId: t.id, label: t.subject });

  // Clear the caller's typing state when the thread closes.
  useEffect(() => () => setTypingRef.current(false), [setTypingRef]);

  // The newest message stays in view.
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- a new message is the trigger: scroll to it
  }, [t.messages.length]);

  // The current user's ID, from the messages marked as mine (the contract has no "me" on a thread).
  const myUserId = t.messages.find((m) => m.mine)?.sender.userId ?? me.data?.user.id;
  const others = t.members.filter((m) => m.userId !== myUserId);
  const copiedNames = t.members.filter((m) => m.copied).map((m) => m.name);
  const reader = me.data?.user ? `${me.data.user.firstName} ${me.data.user.lastName}` : null;
  const showNames = others.length > 0 && others.length <= 3;
  const caption = `${names(
    t.members.map((m) =>
      m.copied ? `${m.name} ${tr("console.care.care.messages.copied")}` : m.name,
    ),
  )} · ${tr("console.care.care.messages.peopleCount", { count: t.members.length })}`;
  const readerTime = `${tr("console.care.care.messages.todayAt", {
    time: formatTime(openedAt.toISOString()),
  })}`;

  const clearComposer = () => {
    setMode(null);
    setBody("");
    setChips([]);
    setIsEmpty(true);
  };

  const submit = async () => {
    try {
      const r = composerRequest(mode, {
        threadId: t.id,
        body,
        attachments: files,
        mentions: mentionTargets(chips, body, t.members, myUserId),
      });
      if (r.kind === "edit") {
        await edit.mutateAsync(r.input);
        clearComposer();
        typing.setTyping(false);
        return;
      }
      await send.mutateAsync(r.input);
      setMode(null);
      setBody("");
      setChips([]);
      setIsEmpty(true);
      setFiles([]);
      setAttaching(false);
      typing.setTyping(false);
    } catch (e) {
      notify.danger(errorSentence(e));
    }
  };

  const sendVoice = async (file: File, seconds: number) => {
    setRecording(false);
    setSendingVoice(true);
    try {
      const ref = await voiceUpload.upload(file, { durationSeconds: seconds });
      // A voice message never edits: while editing it is sent as a plain message.
      const r = composerRequest(mode?.kind === "reply" ? mode : null, {
        threadId: t.id,
        body: "",
        attachments: [ref],
      });
      if (r.kind === "send") await send.mutateAsync(r.input);
      if (mode?.kind === "reply") setMode(null);
    } catch (e) {
      notify.danger(errorSentence(e));
    } finally {
      setSendingVoice(false);
    }
  };

  return (
    <div className="flex min-h-0 flex-1">
      <div className={clsx("min-w-0 flex-1 flex-col", membersOpen ? "flex max-lg:hidden" : "flex")}>
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 md:px-5">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            {onBack ? (
              <Button
                isIconOnly
                aria-label={tr("console.care.care.messages.backToList")}
                variant="ghost"
                onPress={onBack}
              >
                <ChevronLeft aria-hidden className="size-4 rtl:-scale-x-100" />
              </Button>
            ) : null}
            <div aria-hidden className="flex shrink-0 items-center">
              {t.members.slice(0, 3).map((m) => (
                <StaffAvatar
                  key={m.userId}
                  decorative
                  avatar={m.avatar}
                  className="-ms-2 size-7 rounded-full ring-2 ring-surface first:ms-0"
                  name={m.name}
                  role={avatarRoleOf(m.kind)}
                  seed={m.userId}
                  userId={m.userId}
                />
              ))}
            </div>
            <div className="min-w-0">
              <h3 className="type-h4 truncate font-semibold">
                <bdi>{t.subject}</bdi>
              </h3>
              <p className="type-small truncate text-muted">
                <bdi>{caption}</bdi>
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {t.involvesMinor ? (
              <Chip size="sm" variant="soft">
                <ShieldCheck aria-hidden className="size-3" />
                <Chip.Label>{tr("console.care.care.messages.underEighteen")}</Chip.Label>
              </Chip>
            ) : null}
            {t.athletes[0] && !t.oversight ? (
              <Chip size="sm" variant="soft">
                <Chip.Label>
                  {tr("console.care.care.messages.aboutAthlete", { name: t.athletes[0].name })}
                </Chip.Label>
              </Chip>
            ) : null}
            <Button
              aria-pressed={membersOpen}
              size="sm"
              variant="secondary"
              onPress={() => setMembersOpen((v) => !v)}
            >
              <Persons aria-hidden className="size-4" />
              {tr("console.care.care.messages.members")}
              <span className="type-small text-muted">{t.members.length}</span>
            </Button>
            {t.canMute ? <MuteMenu t={t} /> : null}
            {t.oversight ? null : <ThreadListActions t={t} />}
          </div>
        </header>
        {t.oversight || t.involvesMinor || onlineNames.length || t.notice ? (
          <div className="space-y-2 px-4 pt-3 md:px-5">
            {t.oversight ? (
              <Notice icon={Eye} kind="warning">
                {reader
                  ? tr("console.care.care.messages.oversightLogged", {
                      who: reader,
                      when: readerTime,
                    })
                  : tr("console.care.care.messages.oversightNotice")}
              </Notice>
            ) : t.involvesMinor ? (
              <>
                <CopiedNotice names={copiedNames} />
                <p className="type-small flex items-start gap-2 text-muted">
                  <Lock aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                  {tr("console.care.care.messages.retentionLine", {
                    date: formatDate(t.retainUntil),
                  })}
                </p>
              </>
            ) : null}
            {onlineNames.length ? (
              <p aria-live="polite" className="type-small flex items-center gap-1.5 text-muted">
                <CircleFill aria-hidden className="size-2 text-success" />
                {tr("console.care.care.messages.onlineNow", { names: onlineNames.join(", ") })}
              </p>
            ) : null}
            {t.notice ? <p className="type-small text-muted">{t.notice}</p> : null}
          </div>
        ) : null}
        <ol
          aria-label={tr("console.care.care.messages.title")}
          className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4 md:px-5"
        >
          {t.messages.map((m) => (
            <li key={m.id} className={clsx("flex", m.mine ? "justify-end" : "justify-start")}>
              <MessageBubble
                author={m.sender.name}
                edited={m.edited}
                mine={m.mine}
                sentAt={m.sentAt}
                footer={
                  m.mine || m.reportCount || (m.canReport && !m.reportedByMe) || canAct ? (
                    <>
                      {m.mine ? (
                        <DeliveryTicks delivery={m.delivery} summary={m.receiptSummary} />
                      ) : null}
                      {m.reportCount ? (
                        <span className="text-warning">
                          {tr("console.care.care.messages.reportedTimes", { count: m.reportCount })}
                        </span>
                      ) : null}
                      {m.canReport && !m.reportedByMe ? (
                        <Button size="sm" variant="ghost" onPress={() => setReporting(m)}>
                          <Flag aria-hidden className="size-3" />
                          {tr("console.care.care.messages.report")}
                        </Button>
                      ) : null}
                      {canAct ? (
                        <MessageMenu
                          m={m}
                          onEdit={() => {
                            setMode({ kind: "edit", m });
                            setBody(m.body);
                            setChips([]);
                            setIsEmpty(m.body.trim() === "");
                            setFiles([]);
                            setAttaching(false);
                          }}
                          onReact={(emoji) => {
                            const r = reactionToggle(m.reactions, emoji);
                            void reactions.toggle(m.id, r.emoji, r.on);
                          }}
                          onReply={() => {
                            if (replyClearsComposer(mode)) clearComposer();
                            setMode({ kind: "reply", m });
                          }}
                        />
                      ) : null}
                    </>
                  ) : null
                }
              >
                {m.replyTo ? <ReplyQuoteLine quote={m.replyTo} /> : null}
                {m.body ? (
                  <p className="whitespace-pre-wrap type-small" dir="auto">
                    {m.body}
                  </p>
                ) : null}
                <MessageAttachments files={m.attachments} />
                {m.links.map((l) => (
                  <LinkCard key={l.url} link={l} />
                ))}
                <ReactionChips
                  disabled={!canAct || reactions.isPending}
                  reactions={m.reactions}
                  onToggle={(emoji, on) => void reactions.toggle(m.id, emoji, on)}
                />
                {t.oversight && m.revisions.length > 0 ? <EditHistory m={m} /> : null}
              </MessageBubble>
            </li>
          ))}
          <li ref={endRef} aria-hidden className="h-0" />
        </ol>
        {/* Typing indicator */}
        {typing.typingNames.length > 0 ? (
          <p
            className="type-small border-t border-border px-4 py-2 text-muted md:px-5"
            aria-live="polite"
          >
            {typing.typingNames.length === 1
              ? tr("console.care.care.messages.typingOne", { name: typing.typingNames[0] })
              : tr("console.care.care.messages.typingSeveral", {
                  names: typing.typingNames.join(", "),
                  count: typing.typingNames.length,
                })}
          </p>
        ) : null}
        {t.postBlocked === null ? (
          <footer className="sticky bottom-0 space-y-2 border-t border-border bg-surface px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:px-5">
            {mode ? <ComposerMode mode={mode} onCancel={clearComposer} /> : null}
            {attaching && mode?.kind !== "edit" ? (
              <FileDropzone
                multiple
                purpose="message"
                value={files}
                onBusyChange={setUploading}
                onChange={setFiles}
              />
            ) : null}
            <RichTextEditor
              capabilities={{ tokens: false, mentions: true }}
              format="text"
              label={
                showNames
                  ? tr("console.care.care.messages.replyTo", {
                      names: names(others.map((m) => m.name)),
                    })
                  : tr("console.care.care.messages.replyToAll")
              }
              limit={{ kind: "characters", max: MAX_MESSAGE_LENGTH }}
              placeholder={tr("console.care.care.messages.writePlaceholder")}
              rows={2}
              value={body}
              onBlur={() => {
                typedAt.current = 0;
                typing.setTyping(false);
              }}
              onChange={(v, d) => {
                setBody(v);
                setChips(d.mentions);
                setIsEmpty(d.isEmpty);
                if (Date.now() - typedAt.current > 2_000) {
                  typedAt.current = Date.now();
                  typing.setTyping(true);
                }
              }}
            />
            {recording ? (
              <VoiceRecorder
                onCancel={(reason) => {
                  setRecording(false);
                  if (reason) notify.danger(reason);
                }}
                onDone={(file, seconds) => void sendVoice(file, seconds)}
              />
            ) : (
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Button
                    isIconOnly
                    aria-expanded={attaching}
                    aria-label={tr("console.care.care.messages.attachFile")}
                    isDisabled={mode?.kind === "edit"}
                    size="sm"
                    variant="secondary"
                    onPress={() => setAttaching((v) => !v)}
                  >
                    <Paperclip aria-hidden className="size-4" />
                  </Button>
                  {canRecordVoice() ? (
                    <Button
                      isIconOnly
                      aria-busy={sendingVoice}
                      aria-label={
                        sendingVoice
                          ? tr("console.care.care.messages.voice.sending")
                          : tr("console.care.care.messages.voice.record")
                      }
                      isDisabled={mode?.kind === "edit" || sendingVoice || send.isPending}
                      size="sm"
                      variant="secondary"
                      onPress={() => setRecording(true)}
                    >
                      <Microphone
                        aria-hidden
                        className={clsx("size-4", sendingVoice && "animate-pulse")}
                      />
                    </Button>
                  ) : null}
                </div>
                <Button
                  isDisabled={
                    (mode?.kind === "edit"
                      ? !canSaveEdit(mode, { body, isEmpty, pending: edit.isPending })
                      : !canSend({
                          isEmpty,
                          files: files.length,
                          uploading,
                          sending: send.isPending,
                        })) || body.length > MAX_MESSAGE_LENGTH
                  }
                  variant="primary"
                  onPress={() => void submit()}
                >
                  {mode?.kind === "edit"
                    ? tr("console.care.care.messages.saveEdit")
                    : tr("console.care.care.messages.send")}
                  <ArrowRight aria-hidden className="size-4 rtl:-scale-x-100" />
                </Button>
              </div>
            )}
            {sendingVoice ? (
              <p aria-live="polite" className="type-small text-muted">
                {tr("console.care.care.messages.voice.sending")}
              </p>
            ) : null}
            <p className="type-small text-muted">
              {showNames
                ? tr("console.care.care.messages.seesWhatYouWrite", {
                    count: others.length,
                    names: names(others.map((m) => firstName(m.name))),
                  })
                : tr("console.care.care.messages.everyoneSees")}
            </p>
          </footer>
        ) : (
          // The server said why this person cannot post here; its words, unchanged.
          <div className="space-y-2 border-t border-border px-4 py-3 md:px-5">
            {t.oversight ? (
              <p className="type-small flex items-center gap-2 text-muted">
                <Lock aria-hidden className="size-4 shrink-0" />
                {tr("console.care.care.messages.readOnly")}
              </p>
            ) : null}
            <Notice kind="info">{t.postBlocked}</Notice>
          </div>
        )}
      </div>
      {membersOpen ? (
        <MembersPanel
          canCompose={canCompose}
          myUserId={myUserId}
          t={t}
          onClose={() => setMembersOpen(false)}
        />
      ) : null}
      <NotePrompt
        confirmLabel={tr("console.care.care.messages.reportConfirm")}
        description={tr("console.care.care.messages.reportDescription")}
        isOpen={reporting !== null}
        label={tr("console.care.care.messages.reportLabel")}
        title={tr("console.care.care.messages.reportTitle")}
        tone="danger"
        onOpenChange={(o) => !o && setReporting(null)}
        onSubmit={async (note) => {
          try {
            const r = await report.mutateAsync({ messageId: reporting!.id, note });
            notify.success(r.message);
          } catch (e) {
            notify.danger(errorSentence(e));
          }
        }}
      />
    </div>
  );
}

/** Oversight only: the original and every revision, oldest first, as the server kept them. */
function EditHistory({ m }: { m: MessageView }) {
  const tr = useT();
  const when = useWhen();
  return (
    <InlineDisclosure
      className="type-small rounded-control border border-border bg-background px-2 py-1"
      label={tr("console.care.care.messages.editHistory", { count: m.revisions.length })}
    >
      <ol className="mt-1 space-y-1">
        {m.revisions.map((r, i) => (
          <li key={`${r.at}-${i}`}>
            <span className="text-muted">
              {i === 0
                ? tr("console.care.care.messages.originalAt", { when: when(r.at) })
                : tr("console.care.care.messages.revisedAt", { when: when(r.at) })}
            </span>
            <p className="whitespace-pre-wrap" dir="auto">
              {r.body}
            </p>
          </li>
        ))}
      </ol>
    </InlineDisclosure>
  );
}

function Compose({
  isOpen,
  onDone,
  broadcastTargets,
  canGroup,
  initialQuery,
}: {
  initialQuery: string;
  isOpen: boolean;
  onDone: (threadId: string | null) => void;
  broadcastTargets: readonly { teamId: string; label: string; recipients: number }[];
  /** Staff may start a group conversation (two or more people). */
  canGroup: boolean;
}) {
  const tr = useT();
  return (
    <OverlaySheet
      ariaLabel={tr("console.care.care.messages.newMessage")}
      isOpen={isOpen}
      size="md"
      onOpenChange={(o) => !o && onDone(null)}
    >
      {isOpen ? (
        <ComposeBody
          broadcastTargets={broadcastTargets}
          canGroup={canGroup}
          initialQuery={initialQuery}
          onDone={onDone}
        />
      ) : null}
    </OverlaySheet>
  );
}

function ComposeBody({
  onDone,
  broadcastTargets,
  canGroup,
  initialQuery,
}: {
  initialQuery: string;
  onDone: (threadId: string | null) => void;
  broadcastTargets: readonly { teamId: string; label: string; recipients: number }[];
  canGroup: boolean;
}) {
  const tr = useT();
  const [mode, setMode] = useState<"people" | "group" | "team">("people");
  // Whole team: a one-way announcement, or a conversation everyone can answer in.
  const [teamKind, setTeamKind] = useState<"announcement" | "conversation">("announcement");
  const [q, setQ] = useState(initialQuery);
  const [picked, setPicked] = useState<MessageContact[]>([]);
  const [teamId, setTeamId] = useState<string>("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [shown, setShown] = useState(false);
  const contacts = useMessageContacts(q, mode !== "team");
  const preview = useThreadPreview(
    picked.map((p) => p.userId),
    mode === "group",
  );
  const start = useStartThread();
  const broadcast = useSendBroadcast();
  const group = useStartGroup();
  const busy = start.isPending || broadcast.isPending || group.isPending;
  const error =
    mode === "people" && !picked.length
      ? tr("console.care.care.messages.chooseRecipients")
      : mode === "group" && picked.length < 2
        ? tr("console.care.care.messages.groupNeedsTwo")
        : mode === "team" && !teamId
          ? tr("console.care.care.messages.chooseTeam")
          : subject.trim().length < 2
            ? tr("console.care.care.messages.addSubject")
            : !body.trim()
              ? tr("console.care.care.messages.writeMessage")
              : mode !== "team" && preview.data && !preview.data.ok
                ? (preview.data.reason ?? tr("console.care.care.messages.notAllowed"))
                : undefined;
  const id = "compose-message";
  return (
    <ResourceDrawer
      primary={{ label: tr("console.care.care.messages.send"), form: id, isPending: busy }}
      subtitle={tr("console.care.care.messages.keptForSafeguarding")}
      title={tr("console.care.care.messages.newMessage")}
    >
      <OverlayForm
        id={id}
        isDirty={!!(subject.trim() || body.trim()) && !busy}
        onSubmit={async () => {
          setShown(true);
          if (error) return;
          try {
            const userIds = picked.map((p) => p.userId);
            const t =
              mode === "team"
                ? teamKind === "conversation"
                  ? await group.mutateAsync({ teamId, subject, body })
                  : await broadcast.mutateAsync({ teamId, subject, body })
                : mode === "group"
                  ? await group.mutateAsync({ userIds, subject, body })
                  : await start.mutateAsync({ userIds, subject, body });
            onDone(t.id);
          } catch (e) {
            notify.danger(errorSentence(e));
          }
        }}
      >
        <div className="space-y-4">
          {broadcastTargets.length || canGroup ? (
            <ViewSwitcher
              ariaLabel={tr("console.care.care.messages.sendTo")}
              options={[
                { id: "people" as const, label: tr("console.care.care.messages.people") },
                ...(canGroup
                  ? [{ id: "group" as const, label: tr("console.care.care.messages.group") }]
                  : []),
                ...(broadcastTargets.length
                  ? [{ id: "team" as const, label: tr("console.care.care.messages.wholeTeam") }]
                  : []),
              ]}
              value={mode}
              onChange={setMode}
            />
          ) : null}
          {mode === "team" ? (
            <div className="space-y-3">
              <Bound
                field={{
                  name: "team",
                  label: tr("console.care.care.messages.team"),
                  kind: "select",
                  options: broadcastTargets.map((t) => ({
                    id: t.teamId,
                    label: `${t.label} · ${tr("console.care.care.messages.recipients", { count: t.recipients })}`,
                  })),
                }}
                value={teamId}
                onChange={(v) => setTeamId(String(v ?? ""))}
              />
              <ViewSwitcher
                ariaLabel={tr("console.care.care.messages.teamKind")}
                options={[
                  {
                    id: "announcement" as const,
                    label: tr("console.care.care.messages.teamAnnouncement"),
                  },
                  {
                    id: "conversation" as const,
                    label: tr("console.care.care.messages.teamConversation"),
                  },
                ]}
                value={teamKind}
                onChange={setTeamKind}
              />
              <p className="type-small flex items-start gap-1.5 text-muted">
                {teamKind === "conversation" ? (
                  <Persons aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                ) : (
                  <Megaphone aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                )}
                {teamKind === "conversation"
                  ? tr("console.care.care.messages.teamConversationHint")
                  : tr("console.care.care.messages.teamHint")}
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {mode === "group" ? (
                <p className="type-small flex items-start gap-1.5 text-muted">
                  <Persons aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                  {tr("console.care.care.messages.groupHint")}
                </p>
              ) : null}
              <Bound
                field={{
                  name: "to",
                  label: tr("console.care.care.messages.to"),
                  kind: "text",
                  placeholder: tr("console.care.care.messages.searchContacts"),
                }}
                value={q}
                onChange={(v) => setQ(String(v ?? ""))}
              />
              {picked.length ? (
                <div className="flex flex-wrap gap-1.5">
                  {picked.map((p) => (
                    <Chip key={p.userId} size="sm" variant="soft">
                      <Chip.Label>{p.name}</Chip.Label>
                      <button
                        aria-label={tr("console.care.care.messages.remove", { name: p.name })}
                        className="ms-1"
                        type="button"
                        onClick={() => setPicked((xs) => xs.filter((x) => x.userId !== p.userId))}
                      >
                        ×
                      </button>
                    </Chip>
                  ))}
                </div>
              ) : null}
              <ul className="max-h-56 overflow-y-auto rounded-surface border border-border">
                {(contacts.data ?? [])
                  .filter((c) => !picked.some((p) => p.userId === c.userId))
                  .slice(0, 12)
                  .map((c) => (
                    <li key={c.userId} className="border-b border-border last:border-b-0">
                      <button
                        className="block w-full px-3 py-2 text-start hover:bg-surface-row-hover"
                        type="button"
                        onClick={() => setPicked((xs) => [...xs, c])}
                      >
                        <span className="font-medium">{c.name}</span>
                        <span className="type-small block text-muted">{c.detail}</span>
                      </button>
                    </li>
                  ))}
              </ul>
              {preview.data?.members.some((m) => m.copied) ? (
                <CopiedNotice
                  names={preview.data.members.filter((m) => m.copied).map((m) => m.name)}
                />
              ) : preview.data?.notice ? (
                <Notice icon={ShieldCheck} kind="info">
                  {preview.data.notice}
                </Notice>
              ) : null}
            </div>
          )}
          <Bound
            field={{
              name: "subject",
              label: tr("console.care.care.messages.subject"),
              kind: "text",
              required: true,
            }}
            value={subject}
            onChange={(v) => setSubject(String(v ?? ""))}
          />
          <RichTextEditor
            capabilities={{ tokens: false, mentions: false }}
            errorMessage={shown ? error : undefined}
            format="text"
            isInvalid={shown && !!error && !body.trim()}
            isRequired
            label={tr("console.care.care.messages.message")}
            placeholder={tr("console.care.care.messages.writeMessage")}
            rows={5}
            value={body}
            onChange={(v) => setBody(v)}
          />
        </div>
      </OverlayForm>
    </ResourceDrawer>
  );
}
