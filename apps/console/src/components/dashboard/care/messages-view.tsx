import type { MessageContact, MessageView, ThreadDetail, ThreadSummary } from "@academorix/api";
import {
  useMessageContacts,
  useMessageInbox,
  useMessageThread,
  useReportMessage,
  useSendBroadcast,
  useSendMessage,
  useStartThread,
  useThreadPreview,
} from "@academorix/api/react";
import { formatFileSize, type FileDraft, type Id } from "@academorix/domain";
import { Flag, Megaphone, Paperclip, ShieldCheck } from "@gravity-ui/icons";
import { Button, Chip, TextArea } from "@heroui/react";
import { errorSentence, notify } from "@/components/platform/notify";
import { clsx } from "clsx";
import { useRef, useState } from "react";

import { SummariseChip, useAssistantContext } from "../assistant";
import { useSearchParams } from "react-router";

import { Bound, errorText, NotePrompt } from "../commerce/kit";
import { OverlayForm, OverlaySheet, ResourceDrawer } from "../drawer";
import { PageShell, ViewSwitcher } from "../layout";
import { ErrorNote, RowsSkeleton } from "../ui";
import { fileToDraft, formatWhen } from "./kit";

/*
 * /messages (M10) — the staff inbox. Threads with families and adult athletes; a guardian is
 * copied automatically on every thread with an athlete under 18. Staff can't delete. A
 * message can be reported to the safeguarding lead. The DSL (restricted `messages.oversee`)
 * gets an "Oversight" view of every thread — each read is logged.
 */
export function MessagesView() {
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState("");
  const [scope, setScope] = useState<"mine" | "oversight">("mine");
  const [composing, setComposing] = useState(false);
  const inbox = useMessageInbox({ scope, q });
  const selected =
    (params.get("thread") as Id<"thread"> | null) ?? inbox.data?.threads[0]?.id ?? null;
  const open = (id: string) => setParams({ thread: id }, { replace: true });

  return (
    <PageShell
      actions={
        inbox.data?.canCompose ? (
          <Button size="sm" variant="primary" onPress={() => setComposing(true)}>
            New message
          </Button>
        ) : undefined
      }
      description="Families and adult athletes. Guardians are copied on every thread with an athlete under 18; messages are kept for safeguarding."
      pageId="messages"
      search={{ value: q, onChange: setQ, label: "Search messages" }}
      title="Messages"
      variant="canvas"
      views={
        inbox.data?.canOversee ? (
          <ViewSwitcher
            ariaLabel="Whose threads"
            options={[
              { id: "mine", label: "My threads" },
              { id: "oversight", label: "Oversight (DSL)" },
            ]}
            value={scope}
            onChange={setScope}
          />
        ) : undefined
      }
    >
      <div className="grid h-full min-h-0 grid-cols-1 gap-4 md:grid-cols-[320px_1fr]">
        <aside
          aria-label="Conversations"
          className="min-h-0 overflow-y-auto rounded-md border border-border bg-surface"
        >
          {inbox.isError ? (
            <ErrorNote error={inbox.error} onRetry={() => void inbox.refetch()} />
          ) : null}
          {!inbox.data ? <RowsSkeleton label="Loading conversations" rows={6} /> : null}
          {inbox.data?.threads.length === 0 ? (
            <p className="type-small p-4 text-muted">No conversations yet.</p>
          ) : null}
          <ul>
            {inbox.data?.threads.map((t) => (
              <ThreadItem key={t.id} active={t.id === selected} t={t} onOpen={() => open(t.id)} />
            ))}
          </ul>
        </aside>
        <section
          aria-label="Conversation"
          className="flex min-h-0 flex-col rounded-md border border-border bg-surface"
        >
          {selected ? (
            <ThreadPane id={selected} />
          ) : (
            <p className="type-small p-6 text-muted">Choose a conversation.</p>
          )}
        </section>
      </div>
      <Compose
        broadcastTargets={inbox.data?.broadcastTargets ?? []}
        isOpen={composing}
        onDone={(id) => {
          setComposing(false);
          if (id) open(id);
        }}
      />
    </PageShell>
  );
}

function ThreadItem({
  t,
  active,
  onOpen,
}: {
  t: ThreadSummary;
  active: boolean;
  onOpen: () => void;
}) {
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
          <span
            className={clsx("min-w-0 flex-1 truncate", t.unread ? "font-semibold" : "font-medium")}
          >
            {t.subject}
          </span>
          {t.unread ? (
            <Chip color="accent" size="sm" variant="soft">
              <Chip.Label>{t.unread} new</Chip.Label>
            </Chip>
          ) : null}
        </span>
        <span className="type-small block truncate text-muted">
          {t.kind === "broadcast" ? t.audience?.label : t.members.map((m) => m.name).join(", ")}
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
  const q = useMessageThread(id);
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <RowsSkeleton label="Loading conversation" rows={6} />;
  return <Conversation t={q.data} />;
}

function Conversation({ t }: { t: ThreadDetail }) {
  const send = useSendMessage();
  const report = useReportMessage();
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<FileDraft[]>([]);
  const [reporting, setReporting] = useState<MessageView | null>(null);
  const input = useRef<HTMLInputElement | null>(null);
  // The assistant may summarise the thread — never one read through safeguarding oversight.
  useAssistantContext(t.oversight ? null : { kind: "thread", recordId: t.id, label: t.subject });
  const submit = async () => {
    try {
      await send.mutateAsync({ threadId: t.id, body, attachments: files });
      setBody("");
      setFiles([]);
    } catch (e) {
      notify.danger(errorSentence(e));
    }
  };
  return (
    <>
      <header className="space-y-2 border-b border-border px-5 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="type-h4 font-semibold">{t.subject}</h2>
          {t.oversight ? null : <SummariseChip prompt="Summarise this conversation" />}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {t.members.map((m) => (
            <Chip key={m.userId} size="sm" variant="soft">
              {m.copied ? <ShieldCheck aria-hidden className="size-3" /> : null}
              <Chip.Label>
                {m.name} · {m.detail}
                {m.copied ? " (copied)" : ""}
              </Chip.Label>
            </Chip>
          ))}
        </div>
        {t.notice ? <p className="type-small text-muted">{t.notice}</p> : null}
        {t.oversight ? (
          <p className="type-small rounded-md bg-surface-secondary px-3 py-2">
            You're reading this through safeguarding oversight. This read is logged.
          </p>
        ) : null}
      </header>
      <ol aria-label="Messages" className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
        {t.messages.map((m) => (
          <li key={m.id} className={clsx("flex", m.mine ? "justify-end" : "justify-start")}>
            <div
              className={clsx(
                "max-w-[75%] space-y-1 rounded-lg px-3.5 py-2.5",
                m.mine ? "bg-surface-secondary" : "border border-border",
              )}
            >
              {!m.mine ? <p className="type-label text-muted">{m.sender.name}</p> : null}
              {m.body ? <p className="whitespace-pre-wrap text-sm">{m.body}</p> : null}
              {m.attachments.map((f) => (
                <p
                  key={f.id}
                  className="type-small flex items-center gap-1.5 rounded-md bg-background px-2 py-1"
                >
                  <Paperclip aria-hidden className="size-3.5" />
                  {f.url ? (
                    <a
                      className="text-link underline"
                      href={f.url}
                      rel="noreferrer"
                      target="_blank"
                    >
                      {f.name}
                    </a>
                  ) : (
                    f.name
                  )}
                  <span className="text-muted">· {formatFileSize(f.sizeBytes)}</span>
                </p>
              ))}
              <p className="type-small flex flex-wrap items-center justify-end gap-2 text-muted">
                <span>{formatWhen(m.sentAt)}</span>
                {m.receiptSummary ? <span>· {m.receiptSummary}</span> : null}
                {m.reportCount ? (
                  <span className="text-warning">· reported {m.reportCount}×</span>
                ) : null}
                {m.canReport && !m.reportedByMe ? (
                  <button className="text-link" type="button" onClick={() => setReporting(m)}>
                    <Flag aria-hidden className="me-1 inline size-3" />
                    Report
                  </button>
                ) : null}
              </p>
            </div>
          </li>
        ))}
      </ol>
      {t.postBlocked === null ? (
        <footer className="space-y-2 border-t border-border px-5 py-3">
          {files.length ? (
            <div className="flex flex-wrap gap-1.5">
              {files.map((f, i) => (
                <Chip key={`${f.name}-${i}`} size="sm" variant="soft">
                  <Chip.Label>{f.name}</Chip.Label>
                  <button
                    aria-label={`Remove ${f.name}`}
                    className="ms-1"
                    type="button"
                    onClick={() => setFiles((xs) => xs.filter((_, j) => j !== i))}
                  >
                    ×
                  </button>
                </Chip>
              ))}
            </div>
          ) : null}
          <div className="flex items-end gap-2">
            <input
              ref={input}
              accept="application/pdf,image/*"
              className="hidden"
              type="file"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (f) {
                  const d = await fileToDraft(f);
                  setFiles((xs) => [...xs, d]);
                }
                e.target.value = "";
              }}
            />
            <Button
              isIconOnly
              aria-label="Attach a file"
              size="sm"
              variant="ghost"
              onPress={() => input.current?.click()}
            >
              <Paperclip aria-hidden className="size-4" />
            </Button>
            <TextArea
              aria-label="Message"
              className="min-h-10 flex-1"
              placeholder="Write a message"
              rows={2}
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
            <Button
              isDisabled={send.isPending || (!body.trim() && !files.length)}
              variant="primary"
              onPress={() => void submit()}
            >
              Send
            </Button>
          </div>
        </footer>
      ) : (
        <p className="type-small border-t border-border px-5 py-3 text-muted">{t.postBlocked}</p>
      )}
      <NotePrompt
        confirmLabel="Report to the safeguarding lead"
        description="The message is quoted to the Designated Safeguarding Lead. You'll get a reference; you can't read the case back."
        isOpen={reporting !== null}
        label="What worried you?"
        title="Report this message"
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
}: {
  isOpen: boolean;
  onDone: (threadId: string | null) => void;
  broadcastTargets: readonly { teamId: string; label: string; recipients: number }[];
}) {
  return (
    <OverlaySheet
      ariaLabel="New message"
      isOpen={isOpen}
      size="md"
      onOpenChange={(o) => !o && onDone(null)}
    >
      {isOpen ? <ComposeBody broadcastTargets={broadcastTargets} onDone={onDone} /> : null}
    </OverlaySheet>
  );
}

function ComposeBody({
  onDone,
  broadcastTargets,
}: {
  onDone: (threadId: string | null) => void;
  broadcastTargets: readonly { teamId: string; label: string; recipients: number }[];
}) {
  const [mode, setMode] = useState<"people" | "team">("people");
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<MessageContact[]>([]);
  const [teamId, setTeamId] = useState<string>("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [shown, setShown] = useState(false);
  const contacts = useMessageContacts(q, mode === "people");
  const preview = useThreadPreview(picked.map((p) => p.userId));
  const start = useStartThread();
  const broadcast = useSendBroadcast();
  const busy = start.isPending || broadcast.isPending;
  const error =
    mode === "people" && !picked.length
      ? "Choose who to message"
      : mode === "team" && !teamId
        ? "Choose a team"
        : subject.trim().length < 2
          ? "Add a subject"
          : !body.trim()
            ? "Write a message"
            : preview.data && !preview.data.ok
              ? (preview.data.reason ?? "Not allowed")
              : undefined;
  const id = "compose-message";
  return (
    <ResourceDrawer
      primary={{ label: "Send", form: id, isPending: busy }}
      subtitle="Messages are kept for safeguarding."
      title="New message"
    >
      <OverlayForm
        id={id}
        isDirty={!!(subject.trim() || body.trim()) && !busy}
        onSubmit={async () => {
          setShown(true);
          if (error) return;
          try {
            const t =
              mode === "team"
                ? await broadcast.mutateAsync({ teamId, subject, body })
                : await start.mutateAsync({ userIds: picked.map((p) => p.userId), subject, body });
            onDone(t.id);
          } catch (e) {
            notify.danger(errorSentence(e));
          }
        }}
      >
        <div className="space-y-4">
          {broadcastTargets.length ? (
            <ViewSwitcher
              ariaLabel="Send to"
              options={[
                { id: "people", label: "People" },
                { id: "team", label: "Whole team" },
              ]}
              value={mode}
              onChange={setMode}
            />
          ) : null}
          {mode === "team" ? (
            <Bound
              field={{
                name: "team",
                label: "Team",
                kind: "select",
                options: broadcastTargets.map((t) => ({
                  id: t.teamId,
                  label: `${t.label} · ${t.recipients} recipients`,
                })),
                description:
                  "Guardians of athletes under 18 and adult athletes. Replies come to you privately.",
              }}
              value={teamId}
              onChange={(v) => setTeamId(String(v ?? ""))}
            />
          ) : (
            <div className="space-y-2">
              <Bound
                field={{
                  name: "to",
                  label: "To",
                  kind: "text",
                  placeholder: "Search families and athletes",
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
                        aria-label={`Remove ${p.name}`}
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
            field={{ name: "subject", label: "Subject", kind: "text", required: true }}
            value={subject}
            onChange={(v) => setSubject(String(v ?? ""))}
          />
          <Bound
            error={shown ? error : undefined}
            field={{ name: "body", label: "Message", kind: "textarea", required: true }}
            value={body}
            onChange={(v) => setBody(String(v ?? ""))}
          />
        </div>
      </OverlayForm>
    </ResourceDrawer>
  );
}
