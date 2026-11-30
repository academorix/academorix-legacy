import type { AssistantThreadSummary } from "@academorix/api";
import { Comments, Ellipsis, Pencil, Plus, TrashBin } from "@gravity-ui/icons";
import { Button, Description, Dropdown, Input, Label, Separator, TextField } from "@heroui/react";
import { useState } from "react";

import { ConfirmDialog } from "@/components/dashboard/crud";
import { formatDateTime } from "@/components/dashboard/datetime";
import { useT } from "@/components/i18n/i18n";

/*
 * Saved conversations in the assistant panel (`ai.threads`; apps/academorix/docs/src/internal/standards/ui.md "Assistant
 * answers"). `ConversationsMenu`: "+ New chat" and the person's own saved conversations, most
 * recent first. `ThreadTitle`: the open conversation's title with its menu — Rename (inline, 1–80
 * characters; the server refuses health or safeguarding words) and Delete (ConfirmDialog: the
 * conversation and its answers go for good). With the flag off the list is empty and only
 * "+ New chat" shows.
 */

const NEW = "__new";

export function ConversationsMenu({
  threads,
  currentId,
  onNew,
  onOpen,
}: {
  threads: readonly AssistantThreadSummary[];
  currentId: string | null;
  onNew: () => void;
  onOpen: (id: string) => void;
}) {
  const t = useT();
  return (
    <Dropdown>
      <Button
        isIconOnly
        aria-label={t("console.assistant.threads.menu")}
        className="size-11 shrink-0 sm:size-9"
        data-testid="assistant-threads"
        size="sm"
        variant="ghost"
      >
        <Comments aria-hidden className="size-4" />
      </Button>
      <Dropdown.Popover
        className="max-h-[60vh] w-[min(320px,calc(100vw-2rem))]"
        placement="bottom end"
      >
        <Dropdown.Menu
          aria-label={t("console.assistant.threads.menu")}
          onAction={(key) => (key === NEW ? onNew() : onOpen(String(key)))}
        >
          <Dropdown.Section>
            <Dropdown.Item id={NEW} textValue={t("console.assistant.threads.new")}>
              <span className="flex size-4 shrink-0 items-center">
                <Plus aria-hidden className="size-4" />
              </span>
              <Label>{t("console.assistant.threads.new")}</Label>
            </Dropdown.Item>
          </Dropdown.Section>
          {threads.length ? <Separator /> : null}
          {threads.length ? (
            <Dropdown.Section aria-label={t("console.assistant.threads.saved")}>
              {threads.map((th) => (
                <Dropdown.Item
                  key={th.id}
                  aria-current={th.id === currentId ? "true" : undefined}
                  id={th.id}
                  textValue={th.title}
                >
                  <div className="flex min-w-0 flex-col">
                    <Label className={th.id === currentId ? "truncate font-semibold" : "truncate"}>
                      {th.title}
                    </Label>
                    <Description className="truncate">
                      {formatDateTime(th.lastMessageAt)} ·{" "}
                      {t("console.assistant.threads.messages", { count: th.messageCount })}
                    </Description>
                  </div>
                </Dropdown.Item>
              ))}
            </Dropdown.Section>
          ) : null}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}

export function ThreadTitle({
  title,
  onRename,
  onDelete,
}: {
  title: string;
  /** Resolves once saved; throws (after the toast) when the server refused it. */
  onRename: (title: string) => Promise<unknown>;
  onDelete: () => Promise<unknown>;
}) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(title);
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const clean = draft.replace(/\s+/g, " ").trim();
  const valid = clean.length >= 1 && clean.length <= 80;

  const save = async () => {
    if (!valid || saving) return;
    if (clean === title) return setEditing(false);
    setSaving(true);
    try {
      await onRename(clean);
      setEditing(false);
    } catch {
      /* the toast said why; the field stays open */
    } finally {
      setSaving(false);
    }
  };

  if (editing)
    return (
      <form
        className="flex min-w-0 flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <TextField
          autoFocus
          className="min-w-0 flex-1"
          isInvalid={!valid}
          maxLength={80}
          value={draft}
          onChange={setDraft}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              setEditing(false);
            }
          }}
        >
          <Label className="sr-only">{t("console.assistant.threads.renameLabel")}</Label>
          <Input />
        </TextField>
        <Button
          className="min-h-11 sm:min-h-8"
          isDisabled={!valid}
          isPending={saving}
          size="sm"
          type="submit"
        >
          {t("console.assistant.threads.save")}
        </Button>
        <Button
          className="min-h-11 sm:min-h-8"
          isDisabled={saving}
          size="sm"
          variant="ghost"
          onPress={() => setEditing(false)}
        >
          {t("console.assistant.threads.cancel")}
        </Button>
      </form>
    );

  return (
    <div className="flex min-w-0 items-center gap-1">
      <p
        className="type-small m-0 min-w-0 truncate text-muted"
        data-testid="assistant-thread-title"
      >
        {title}
      </p>
      <Dropdown>
        <Button
          isIconOnly
          aria-label={t("console.assistant.threads.options")}
          className="size-8 shrink-0"
          size="sm"
          variant="ghost"
        >
          <Ellipsis aria-hidden className="size-4" />
        </Button>
        <Dropdown.Popover className="min-w-[200px]" placement="bottom start">
          <Dropdown.Menu
            aria-label={t("console.assistant.threads.options")}
            onAction={(key) => {
              if (key === "rename") {
                setDraft(title);
                setEditing(true);
              } else if (key === "delete") setConfirm(true);
            }}
          >
            <Dropdown.Section>
              <Dropdown.Item id="rename" textValue={t("console.assistant.threads.rename")}>
                <span className="flex size-4 shrink-0 items-center">
                  <Pencil aria-hidden className="size-4" />
                </span>
                <Label>{t("console.assistant.threads.rename")}</Label>
              </Dropdown.Item>
            </Dropdown.Section>
            <Separator />
            <Dropdown.Section>
              <Dropdown.Item
                id="delete"
                textValue={t("console.assistant.threads.delete")}
                variant="danger"
              >
                <span className="flex size-4 shrink-0 items-center">
                  <TrashBin aria-hidden className="size-4" />
                </span>
                <Label>{t("console.assistant.threads.delete")}</Label>
              </Dropdown.Item>
            </Dropdown.Section>
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>
      <ConfirmDialog
        isOpen={confirm}
        spec={{
          title: t("console.assistant.threads.deleteTitle", { title }),
          body: t("console.assistant.threads.deleteBody"),
          confirmLabel: t("console.assistant.threads.deleteConfirm"),
          tone: "danger",
        }}
        onConfirm={async () => {
          try {
            await onDelete();
          } catch {
            /* the toast said why */
          }
        }}
        onOpenChange={setConfirm}
      />
    </div>
  );
}
