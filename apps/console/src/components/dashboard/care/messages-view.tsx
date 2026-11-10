import type {
  FileRef,
  MessageContact,
  MessageView,
  ThreadDetail,
  ThreadSummary,
} from "@academorix/api";
import {
  useMessageContacts,
  useMessageInbox,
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
import type { Id } from "@academorix/domain";
import {
  Bell,
  BellSlash,
  CircleFill,
  Flag,
  Megaphone,
  Paperclip,
  Persons,
  ShieldCheck,
} from "@gravity-ui/icons";
import { Button, Chip, Dropdown, Label, TextArea } from "@heroui/react";
import { EmptyState } from "@/components/platform/empty-state";
import { FileDropzone } from "@/components/platform/files/file-dropzone";
import { errorSentence, notify } from "@/components/platform/notify";
import { clsx } from "clsx";
import { useEffect, useRef, useState } from "react";

import { SummariseChip, useAssistantContext } from "../assistant";
import { useSearchParams } from "react-router";

import { useT } from "@/lib/i18n";

import { Bound, NotePrompt } from "../commerce/kit";
import { OverlayForm, OverlaySheet, ResourceDrawer } from "../drawer";
import { PageShell, ViewSwitcher } from "../layout";
import { ErrorNote, RowsSkeleton } from "../ui";
import { formatWhen } from "./kit";
import { MentionPicker } from "./mention-picker";
import { DeliveryTicks, LinkCard, MessageAttachments } from "./message-parts";
import { activeMention, applyMention, collectMentions } from "./mentions";

/*
 * /messages (M10) — the staff inbox. Threads with families and adult athletes; a guardian is
 * copied automatically on every thread with an athlete under 18. Staff can't delete. A
 * message can be reported to the safeguarding lead. The DSL (restricted `messages.oversee`)
 * gets an "Oversight" view of every thread — each read is logged.
 *
 * Row 2.70: group and team conversations (every member sees every reply), sent / delivered /
 * read ticks, pictures, voice messages and link previews in the bubbles, and who is in a
 * conversation right now (its presence room) on the first rows and in the open thread.
 */

/** Rows that join their thread's presence room: the first screen of the list, no more. */
const PRESENCE_ROWS = 12;

export function MessagesView() {
  const tr = useT();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState("");
  const [scope, setScope] = useState<"mine" | "oversight">("mine");
  const [composing, setComposing] = useState(false);
  const [prefill, setPrefill] = useState("");
  const inbox = useMessageInbox({ scope, q });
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
  const selected =
    (params.get("thread") as Id<"thread"> | null) ?? inbox.data?.threads[0]?.id ?? null;
  const open = (id: string) => setParams({ thread: id }, { replace: true });

  return (
    <PageShell
      actions={
        inbox.data?.canCompose ? (
          <Button size="sm" variant="primary" onPress={() => setComposing(true)}>
            {tr("console.care.care.messages.newMessage")}
          </Button>
        ) : undefined
      }
      description={tr("console.care.care.messages.description")}
      pageId="messages"
      search={{ value: q, onChange: setQ, label: tr("console.care.care.messages.search") }}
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
      <div className="grid h-full min-h-0 grid-cols-1 gap-4 md:grid-cols-[320px_1fr]">
        <aside
          aria-label={tr("console.care.care.messages.conversations")}
          className="min-h-0 overflow-y-auto rounded-md border border-border bg-surface"
        >
          {/* Message search hits */}
          {q.trim().length >= 2 ? <MessageSearchHits q={q} onSelect={(id) => open(id)} /> : null}
          {inbox.isError ? (
            <ErrorNote error={inbox.error} onRetry={() => void inbox.refetch()} />
          ) : null}
          {inbox.isPending ? (
            <RowsSkeleton label={tr("console.care.care.messages.loadingConversations")} rows={6} />
          ) : null}
          {inbox.data?.threads.length === 0 ? (
            <EmptyState
              className="px-4 py-10"
              pictogram="message"
              title={tr("console.care.care.messages.noConversations")}
              why={tr("console.care.care.messages.noConversationsWhy")}
            />
          ) : null}
          <ul>
            {inbox.data?.threads.map((t, i) => (
              <ThreadItem
                key={t.id}
                active={t.id === selected}
                live={i < PRESENCE_ROWS && scope === "mine"}
                t={t}
                onOpen={() => open(t.id)}
              />
            ))}
          </ul>
        </aside>
        <section
          aria-label={tr("console.care.care.messages.conversation")}
          className="flex min-h-0 flex-col rounded-md border border-border bg-surface"
        >
          {selected ? (
            <ThreadPane id={selected} />
          ) : (
            <p className="type-small p-6 text-muted">
              {tr("console.care.care.messages.chooseConversation")}
            </p>
          )}
        </section>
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
              className="block w-full rounded-md px-2 py-1.5 text-start hover:bg-surface-secondary"
              type="button"
              onClick={() => onSelect(h.threadId)}
            >
              <p className="truncate font-medium">{h.senderName}</p>
              <p className="type-small truncate text-muted">
                {h.snippet} · {formatWhen(h.sentAt)}
              </p>
            </button>
          </li>
        ))}
      </ul>
    </div>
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
  // An announcement has no other side to be online: its replies go privately.
  const presence = useThreadPresence(t.id, live && t.kind !== "broadcast");
  const online = presence.online.length > 0;
  const kindLabel =
    t.kind === "group"
      ? tr("console.care.care.messages.groupBadge")
      : t.kind === "team"
        ? tr("console.care.care.messages.teamBadge")
        : null;
  return (
    <li className="border-b border-border last:border-b-0">
      <button
        aria-current={active ? "true" : undefined}
        className={clsx(
          "block w-full px-4 py-3 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus",
          active ? "bg-surface-secondary" : "hover:bg-surface-secondary/60",
        )}
        type="button"
        onClick={onOpen}
      >
        <span className="flex items-center gap-2">
          {t.kind === "broadcast" ? (
            <Megaphone aria-hidden className="size-3.5 text-muted" />
          ) : null}
          {kindLabel ? <Persons aria-hidden className="size-3.5 text-muted" /> : null}
          <span
            className={clsx("min-w-0 flex-1 truncate", t.unread ? "font-semibold" : "font-medium")}
          >
            {t.subject}
          </span>
          {online ? (
            <Chip color="success" size="sm" variant="soft">
              <CircleFill aria-hidden className="size-2" />
              <Chip.Label>{tr("console.care.care.messages.online")}</Chip.Label>
            </Chip>
          ) : null}
          {t.muted ? (
            <BellSlash
              aria-label={tr("console.care.care.messages.mutedBadge")}
              role="img"
              className="size-3.5 text-muted"
            />
          ) : null}
          {t.unread ? (
            <Chip color="accent" size="sm" variant="soft">
              <Chip.Label>
                {tr("console.care.care.messages.unreadNew", { count: t.unread })}
              </Chip.Label>
            </Chip>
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
            {t.lastMessage.senderName.split(" ")[0]}: {t.lastMessage.preview}
          </span>
        ) : null}
      </button>
    </li>
  );
}

function ThreadPane({ id }: { id: Id<"thread"> }) {
  const tr = useT();
  const q = useMessageThread(id);
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data)
    return <RowsSkeleton label={tr("console.care.care.messages.loadingConversation")} rows={6} />;
  return <Conversation t={q.data} />;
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

function Conversation({ t }: { t: ThreadDetail }) {
  const tr = useT();
  const send = useSendMessage();
  const report = useReportMessage();
  const typing = useThreadTyping(t.id);
  // Who else has this conversation open now; an oversight read joins no room.
  const presence = useThreadPresence(t.id, !t.oversight);
  const onlineNames = t.members
    .filter((m) => presence.online.includes(m.userId))
    .map((m) => m.name);
  const [body, setBody] = useState("");
  // Attachments upload through the files service as they are dropped; only their refs are sent.
  const [files, setFiles] = useState<FileRef[]>([]);
  const [attaching, setAttaching] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [reporting, setReporting] = useState<MessageView | null>(null);
  const [mentionRect, setMentionRect] = useState<DOMRect | null>(null);
  const [caret, setCaret] = useState(0);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  // Typing is sent at most once per 2 s; the hook switches it off after 4 s of quiet.
  const typedAt = useRef(0);
  const setTypingRef = useRef(typing.setTyping);
  setTypingRef.current = typing.setTyping;

  // The assistant may summarise the thread — never one read through safeguarding oversight.
  useAssistantContext(t.oversight ? null : { kind: "thread", recordId: t.id, label: t.subject });

  // Clear the caller's typing state when the thread closes.
  useEffect(() => () => setTypingRef.current(false), []);

  const active = activeMention(body, caret);
  // Find the current user's ID from messages marked as "mine"
  const myUserId = t.messages.find((m) => m.mine)?.sender.userId;
  const mentionMembers = t.members.filter((m) => m.userId !== myUserId);

  const submit = async () => {
    try {
      const mentions = collectMentions(body, t.members);
      await send.mutateAsync({ threadId: t.id, body, attachments: files, mentions });
      setBody("");
      setFiles([]);
      setAttaching(false);
      typing.setTyping(false);
    } catch (e) {
      notify.danger(errorSentence(e));
    }
  };

  return (
    <>
      <header className="space-y-2 border-b border-border px-5 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="type-h4 font-semibold">{t.subject}</h2>
          <div className="flex items-center gap-2">
            {t.oversight ? null : (
              <SummariseChip prompt={tr("console.care.care.messages.summarise")} />
            )}
            {t.canMute ? <MuteMenu t={t} /> : null}
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {t.members.map((m) => (
            <Chip key={m.userId} size="sm" variant="soft">
              {m.copied ? <ShieldCheck aria-hidden className="size-3" /> : null}
              <Chip.Label>
                {m.name} · {m.detail}
                {m.copied ? ` ${tr("console.care.care.messages.copied")}` : ""}
              </Chip.Label>
            </Chip>
          ))}
        </div>
        {onlineNames.length ? (
          <p aria-live="polite" className="type-small flex items-center gap-1.5 text-muted">
            <CircleFill aria-hidden className="size-2 text-success" />
            {tr("console.care.care.messages.onlineNow", { names: onlineNames.join(", ") })}
          </p>
        ) : null}
        {t.notice ? <p className="type-small text-muted">{t.notice}</p> : null}
        {t.oversight ? (
          <p className="type-small rounded-md bg-surface-secondary px-3 py-2">
            {tr("console.care.care.messages.oversightNotice")}
          </p>
        ) : null}
      </header>
      <ol
        aria-label={tr("console.care.care.messages.title")}
        className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4"
      >
        {t.messages.map((m) => (
          <li key={m.id} className={clsx("flex", m.mine ? "justify-end" : "justify-start")}>
            <div
              className={clsx(
                "max-w-[75%] space-y-1 rounded-lg px-3.5 py-2.5",
                m.mine ? "bg-surface-secondary" : "border border-border",
              )}
            >
              {!m.mine ? <p className="type-label text-muted">{m.sender.name}</p> : null}
              {m.body ? <p className="whitespace-pre-wrap type-small">{m.body}</p> : null}
              <MessageAttachments files={m.attachments} />
              {m.links.map((l) => (
                <LinkCard key={l.url} link={l} />
              ))}
              <p className="type-small flex flex-wrap items-center justify-end gap-2 text-muted">
                <span>{formatWhen(m.sentAt)}</span>
                {m.mine ? <DeliveryTicks delivery={m.delivery} summary={m.receiptSummary} /> : null}
                {m.reportCount ? (
                  <span className="text-warning">
                    · {tr("console.care.care.messages.reportedTimes", { count: m.reportCount })}
                  </span>
                ) : null}
                {m.canReport && !m.reportedByMe ? (
                  <button className="text-link" type="button" onClick={() => setReporting(m)}>
                    <Flag aria-hidden className="me-1 inline size-3" />
                    {tr("console.care.care.messages.report")}
                  </button>
                ) : null}
              </p>
            </div>
          </li>
        ))}
      </ol>
      {/* Typing indicator */}
      {typing.typingNames.length > 0 ? (
        <p className="type-small border-t border-border px-5 py-2 text-muted" aria-live="polite">
          {typing.typingNames.length === 1
            ? tr("console.care.care.messages.typingOne", { name: typing.typingNames[0] })
            : tr("console.care.care.messages.typingSeveral", {
                names: typing.typingNames.join(", "),
                count: typing.typingNames.length,
              })}
        </p>
      ) : null}
      {t.postBlocked === null ? (
        <footer className="relative space-y-2 border-t border-border px-5 py-3">
          {active && mentionRect ? (
            <MentionPicker
              members={mentionMembers}
              onClose={() => setMentionRect(null)}
              onSelect={(member) => {
                const result = applyMention(body, active.start, caret, {
                  userId: member.userId,
                  name: member.name,
                });
                setBody(result.text);
                setCaret(result.caret);
                setMentionRect(null);
              }}
              query={active.query}
              rect={mentionRect}
            />
          ) : null}
          {attaching ? (
            <FileDropzone
              multiple
              purpose="message"
              value={files}
              onBusyChange={setUploading}
              onChange={setFiles}
            />
          ) : null}
          <div className="flex items-end gap-2">
            <Button
              isIconOnly
              aria-expanded={attaching}
              aria-label={tr("console.care.care.messages.attachFile")}
              size="sm"
              variant="ghost"
              onPress={() => setAttaching((v) => !v)}
            >
              <Paperclip aria-hidden className="size-4" />
            </Button>
            <TextArea
              ref={textareaRef}
              aria-label={tr("console.care.care.messages.message")}
              className="min-h-10 flex-1"
              placeholder={tr("console.care.care.messages.writeMessage")}
              rows={2}
              value={body}
              onBlur={() => {
                typedAt.current = 0;
                typing.setTyping(false);
              }}
              onChange={(e) => {
                setBody(e.target.value);
                setCaret(e.target.selectionStart);
                if (Date.now() - typedAt.current > 2_000) {
                  typedAt.current = Date.now();
                  typing.setTyping(true);
                }
                // Update mention rect for picker positioning
                const rect = textareaRef.current?.getBoundingClientRect();
                if (rect) setMentionRect(rect);
              }}
              onKeyDown={(e) => {
                setCaret(e.currentTarget.selectionStart);
                // Escape closes picker
                if (e.key === "Escape" && mentionRect) {
                  setMentionRect(null);
                }
              }}
            />
            <Button
              isDisabled={send.isPending || uploading || (!body.trim() && !files.length)}
              variant="primary"
              onPress={() => void submit()}
            >
              {tr("console.care.care.messages.send")}
            </Button>
          </div>
        </footer>
      ) : (
        <p className="type-small border-t border-border px-5 py-3 text-muted">{t.postBlocked}</p>
      )}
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
    </>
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
              <ul className="max-h-56 overflow-y-auto rounded-md border border-border">
                {(contacts.data ?? [])
                  .filter((c) => !picked.some((p) => p.userId === c.userId))
                  .slice(0, 12)
                  .map((c) => (
                    <li key={c.userId} className="border-b border-border last:border-b-0">
                      <button
                        className="block w-full px-3 py-2 text-start hover:bg-surface-secondary"
                        type="button"
                        onClick={() => setPicked((xs) => [...xs, c])}
                      >
                        <span className="font-medium">{c.name}</span>
                        <span className="type-small block text-muted">{c.detail}</span>
                      </button>
                    </li>
                  ))}
              </ul>
              {preview.data?.notice ? (
                <p className="type-small flex items-start gap-1.5 rounded-md bg-surface-secondary px-3 py-2">
                  <ShieldCheck aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                  {preview.data.notice}
                </p>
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
          <Bound
            error={shown ? error : undefined}
            field={{
              name: "body",
              label: tr("console.care.care.messages.message"),
              kind: "textarea",
              required: true,
            }}
            value={body}
            onChange={(v) => setBody(String(v ?? ""))}
          />
        </div>
      </OverlayForm>
    </ResourceDrawer>
  );
}
