import type { AssistantKind } from "@academorix/api";
import { useApi } from "@academorix/api/react";
import {
  ArrowUp,
  Bell,
  CircleCheck,
  Clock,
  Person,
  Persons,
  Sparkles,
  Xmark,
} from "@gravity-ui/icons";
import { Button, Chip, Label, TextArea, TextField, toast } from "@heroui/react";
import { Sheet } from "@heroui-pro/react/sheet";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type FormEvent,
  type SVGProps,
} from "react";

import { OverlaySheet } from "../drawer";
import { useAssistant, useCurrentAssistantContext } from "./assistant-context";
import { ASSISTANT_ABILITIES, contextLabel, suggestedPrompts } from "./prompts";

/*
 * The Academorix Assistant panel — the console's one AI surface (no AI pages, no sidebar
 * items). A floating right drawer at ≥ 900px, a bottom sheet below (OverlaySheet).
 *
 * There is no engine yet, and the panel never pretends otherwise: a prompt is recorded
 * through `assistantInterest` and answered with a fixed "coming soon — we saved your
 * request" note. "Notify me" puts the user on the launch list.
 */

const WAITLIST_KEY = ["assistant", "waitlist"] as const;

const ABILITY_ICON: Record<AssistantKind, ComponentType<SVGProps<SVGSVGElement>>> = {
  coach: Persons,
  academy: Sparkles,
  athlete: Person,
  parent: Bell,
};

interface Turn {
  id: number;
  prompt: string;
  status: "saving" | "saved" | "failed";
}

function useWaitlist() {
  const api = useApi();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: WAITLIST_KEY, queryFn: () => api.assistantWaitlist() });
  return { notifying: q.data?.notifying ?? false, qc };
}

export function AssistantPanel() {
  const { isOpen, close, request } = useAssistant();
  const ctx = useCurrentAssistantContext();
  const api = useApi();
  const { notifying, qc } = useWaitlist();
  const [draft, setDraft] = useState("");
  const [assistant, setAssistant] = useState<AssistantKind | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const seq = useRef(0);
  const endRef = useRef<HTMLDivElement>(null);

  const record = useMutation({
    mutationFn: (input: { prompt: string; notify: boolean }) =>
      api.assistantInterest({
        idempotencyKey: crypto.randomUUID(),
        context: { route: ctx.route, kind: ctx.kind, recordId: ctx.recordId },
        prompt: input.prompt,
        assistant,
        notify: input.notify,
      }),
    onSuccess: (res) => qc.setQueryData(WAITLIST_KEY, { notifying: res.notifying }),
  });

  const send = (text: string) => {
    const prompt = text.trim();
    if (!prompt) return;
    const id = ++seq.current;
    setTurns((t) => [...t, { id, prompt, status: "saving" }]);
    setDraft("");
    record.mutate(
      { prompt, notify: false },
      {
        onSuccess: () =>
          setTurns((t) => t.map((x) => (x.id === id ? { ...x, status: "saved" } : x))),
        onError: () =>
          setTurns((t) => t.map((x) => (x.id === id ? { ...x, status: "failed" } : x))),
      },
    );
  };

  // A "✨ Summarise" chip (or ⌘J) opened us: prefill, or send the chip's prompt.
  useEffect(() => {
    if (!request) return;
    if (request.assistant) setAssistant(request.assistant);
    if (request.prompt && request.send) send(request.prompt);
    else if (request.prompt) setDraft(request.prompt);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request?.at]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "nearest" });
  }, [turns]);

  const notify = () =>
    record.mutate(
      { prompt: "", notify: true },
      {
        onSuccess: () => toast.success("You're on the list — we'll tell you when it's live."),
        onError: () => toast.danger("Couldn't save that. Try again."),
      },
    );

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    send(draft);
  };

  const prompts = suggestedPrompts(ctx);
  const chip = contextLabel(ctx);

  return (
    <OverlaySheet
      ariaLabel="Academorix Assistant"
      isOpen={isOpen}
      size="sm"
      onOpenChange={(o) => !o && close()}
    >
      <Sheet.Header className="flex flex-row items-start gap-3 border-b border-separator pt-[max(1rem,env(safe-area-inset-top))] pb-3">
        <span
          aria-hidden
          className="grid size-9 shrink-0 place-items-center rounded-md bg-surface-secondary text-(--mark)"
        >
          <Sparkles className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <Sheet.Heading className="type-h3 truncate">Academorix Assistant</Sheet.Heading>
          <p className="type-small mt-0.5 flex flex-wrap items-center gap-1.5 text-muted">
            <Chip size="sm" variant="soft">
              Coming soon
            </Chip>
            {chip ? (
              <span className="truncate" data-testid="assistant-context">
                {chip}
              </span>
            ) : null}
          </p>
        </div>
        <Button
          isIconOnly
          aria-label="Close the assistant"
          className="-me-1.5 size-11 shrink-0 sm:size-9"
          size="sm"
          variant="ghost"
          onPress={close}
        >
          <Xmark aria-hidden className="size-4" />
        </Button>
      </Sheet.Header>

      <Sheet.Body className="min-h-0 flex-1 space-y-5 overflow-y-auto py-4">
        {turns.length ? (
          <ol aria-label="Your requests" className="space-y-3" aria-live="polite">
            {turns.map((t) => (
              <li key={t.id} className="space-y-2">
                <p className="ms-auto w-fit max-w-[85%] rounded-lg bg-surface-secondary px-3 py-2 text-sm">
                  {t.prompt}
                </p>
                <div
                  className="flex max-w-[92%] gap-2 rounded-lg border border-separator px-3 py-2 text-sm"
                  data-testid="assistant-reply"
                  role="status"
                >
                  {t.status === "failed" ? (
                    <span className="text-danger">Couldn&apos;t save that request. Try again.</span>
                  ) : (
                    <>
                      <Clock aria-hidden className="mt-0.5 size-4 shrink-0 text-(--mark)" />
                      <span>
                        <strong className="font-semibold">
                          The Academorix Engine is coming soon
                        </strong>{" "}
                        —{" "}
                        {t.status === "saving" ? "saving your request…" : "we saved your request."}{" "}
                        <span className="text-muted">
                          No answer is generated yet; we&apos;ll use requests like this to decide
                          what it does first.
                        </span>
                      </span>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ol>
        ) : null}
        <div ref={endRef} />

        <section aria-labelledby="assistant-suggested" className="space-y-2">
          <h3 className="type-label text-muted" id="assistant-suggested">
            Suggested
          </h3>
          <div className="flex flex-wrap gap-2">
            {prompts.map((p) => (
              <Button
                key={p}
                className="h-auto min-h-11 justify-start py-2 text-start whitespace-normal sm:min-h-9"
                size="sm"
                variant="secondary"
                onPress={() => send(p)}
              >
                <Sparkles aria-hidden className="size-3.5 shrink-0 text-(--mark)" />
                {p}
              </Button>
            ))}
          </div>
        </section>

        <section aria-labelledby="assistant-abilities" className="space-y-2">
          <h3 className="type-label text-muted" id="assistant-abilities">
            What I can do
          </h3>
          <ul className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2">
            {ASSISTANT_ABILITIES.map((a) => {
              const Icon = ABILITY_ICON[a.id];
              const on = assistant === a.id;
              return (
                <li key={a.id}>
                  <button
                    aria-pressed={on}
                    className={`flex h-full min-h-11 w-full flex-col gap-1 rounded-lg border px-3 py-2.5 text-start transition-colors focus-visible:outline-2 focus-visible:outline-focus ${
                      on
                        ? "border-(--mark) bg-surface-secondary"
                        : "border-separator hover:bg-surface-secondary"
                    }`}
                    type="button"
                    onClick={() => setAssistant(on ? null : a.id)}
                  >
                    <span className="flex items-center gap-1.5 text-sm font-semibold">
                      <Icon aria-hidden className="size-4 text-(--mark)" />
                      {a.title}
                    </span>
                    <span className="type-small text-muted">{a.detail}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>

        <section
          aria-labelledby="assistant-soon"
          className="space-y-2 rounded-lg bg-surface-secondary px-4 py-3"
          data-testid="assistant-coming-soon"
        >
          <h3 className="text-sm font-semibold" id="assistant-soon">
            The Academorix Engine is coming soon
          </h3>
          <p className="type-small text-muted">
            It will only see what your role can see — never safeguarding or medical records — and
            every draft waits for a person to approve it.
          </p>
          {notifying ? (
            <p className="type-small inline-flex items-center gap-1.5" role="status">
              <CircleCheck aria-hidden className="size-4 text-(--mark)" />
              You&apos;re on the list — we&apos;ll tell you when it&apos;s live.
            </p>
          ) : (
            <Button
              className="min-h-11 sm:min-h-9"
              isPending={record.isPending && !turns.some((t) => t.status === "saving")}
              size="sm"
              onPress={notify}
            >
              <Bell aria-hidden className="size-4" />
              Notify me
            </Button>
          )}
        </section>
      </Sheet.Body>

      <Sheet.Footer className="border-t border-separator pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <form className="flex w-full items-end gap-2" onSubmit={onSubmit}>
          <TextField
            aria-label="Ask the assistant"
            className="min-w-0 flex-1"
            value={draft}
            onChange={setDraft}
          >
            <Label className="sr-only">Ask the assistant</Label>
            <TextArea
              data-testid="assistant-input"
              placeholder={
                assistant
                  ? `Ask the ${ASSISTANT_ABILITIES.find((a) => a.id === assistant)!.title.toLowerCase()}…`
                  : "Ask about your academy…"
              }
              rows={2}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send(draft);
                }
              }}
            />
          </TextField>
          <Button
            isIconOnly
            aria-label="Send"
            className="size-11 shrink-0"
            isDisabled={!draft.trim()}
            type="submit"
          >
            <ArrowUp aria-hidden className="size-4" />
          </Button>
        </form>
      </Sheet.Footer>
    </OverlaySheet>
  );
}
