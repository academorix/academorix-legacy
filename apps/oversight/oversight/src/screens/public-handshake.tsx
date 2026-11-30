import type { PublicHandshakeResult } from "@academorix/oversight-api";
import {
  useCompletePublicHandshake,
  useIntentKey,
  useRequestPublicHandshakeCode,
} from "@academorix/oversight-api/react";
import { CircleCheck } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useEffect, useState } from "react";
import { useLocation } from "react-router";

import { CodeField, type CodeState } from "@/components/code-field/code-field";
import { PublicFrame } from "@/components/handshake/public-frame";
import { RepresentativeFields } from "@/components/handshake/representative-fields";
import { VisitorCard } from "@/components/handshake/visitor-card";
import { Panel } from "@/components/kit/kit";
import { Notice } from "@/components/notice/notice";
import { RateLimitNotice, useRetryAfter } from "@/components/retry-after/retry-after";
import { useFmt } from "@/functions/format.function";
import {
  enteredCode,
  publicFailureOf,
  representativeOf,
  representativeProblemsOf,
  tokenOfHash,
  type RepresentativeProblem,
} from "@/functions/handshake.function";
import { useI18n } from "@/components/i18n/i18n";
import { clock, secondsLeft } from "@/functions/countdown.function";
import { useTick } from "@/hooks/use-tick";

/*
 * The public page for an academy that is not on Academorix (`/confirm-visit#<token>`, no sign-in, never listed by a
 * search engine). The inspector's phone shows an address whose fragment holds a token; the fragment never goes to a
 * server or into a referrer. Before the one-time code the page reveals NOTHING about the visit: asking for a code
 * gets the same answer for every token ("if this link is valid, a code was sent to the contact on the licence").
 * With the code, and who stands for the academy, the academy sees only the inspector's name and photo, the authority
 * and the kind of visit. One answer for every wrong code (never sent, run out, already used, another visit's), and a
 * lock after five wrong tries.
 */

type Phase = { kind: "intro" } | { kind: "code" } | { kind: "done"; result: PublicHandshakeResult };

/** Step one: ask for the code. The page says the same for every link. */
function AskStep({
  token,
  asked,
  onAsked,
}: {
  token: string;
  asked: { at: number; wait: number } | null;
  onAsked: (wait: number) => void;
}) {
  const { t } = useI18n();
  const ask = useRequestPublicHandshakeCode();
  const intent = useIntentKey();
  const now = useTick(asked !== null, 1000);
  const wait = useRetryAfter(ask.error);
  const left = asked ? secondsLeft(asked.at + asked.wait * 1000, now) : 0;
  const blocked = left > 0 || wait.waiting;
  const send = () => {
    if (ask.isPending || blocked) return;
    ask.mutate({ token }, { intentKey: intent, onSuccess: (r) => onAsked(r.retryAfterSeconds) });
  };
  return (
    <Panel title={t("oversight.handshake.public.ask.title")}>
      <div className="space-y-4">
        <p className="text-sm text-muted">{t("oversight.handshake.public.ask.why")}</p>
        {asked ? (
          <Notice kind="success" role="status" title={t("oversight.handshake.public.ask.sent")}>
            {t("oversight.handshake.public.ask.sentWhy")}
          </Notice>
        ) : null}
        <RateLimitNotice error={ask.error} />
        {ask.isError && wait.state === "none" ? (
          <Notice
            kind="danger"
            role="alert"
            title={t("oversight.handshake.public.error.generic")}
          />
        ) : null}
        <div className="flex flex-wrap items-center justify-end gap-3">
          {left > 0 ? (
            <span className="text-sm text-muted" role="status">
              {t("oversight.handshake.public.ask.wait", { time: clock(left) })}
            </span>
          ) : null}
          <Button
            isDisabled={blocked}
            isPending={ask.isPending}
            size="sm"
            variant={asked ? "secondary" : "primary"}
            onPress={send}
          >
            {asked
              ? t("oversight.handshake.public.ask.again")
              : t("oversight.handshake.public.ask.send")}
          </Button>
        </div>
      </div>
    </Panel>
  );
}

/** Step two: the code, and who stands for the academy. */
function ConfirmStep({
  token,
  locked,
  onLocked,
  onDone,
}: {
  token: string;
  locked: boolean;
  onLocked: () => void;
  onDone: (result: PublicHandshakeResult) => void;
}) {
  const { t } = useI18n();
  const complete = useCompletePublicHandshake();
  const intent = useIntentKey();
  const [cells, setCells] = useState("");
  const [state, setState] = useState<CodeState>("idle");
  const [attempt, setAttempt] = useState(0);
  const [message, setMessage] = useState<string | undefined>();
  const [role, setRole] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [problems, setProblems] = useState<readonly RepresentativeProblem[]>([]);
  const [notice, setNotice] = useState<"offline" | "fields" | "other" | null>(null);
  const wait = useRetryAfter(complete.error);
  const blocked = locked || wait.waiting;

  const send = () => {
    const code = enteredCode(cells);
    setProblems(representativeProblemsOf({ role, name }));
    const representative = representativeOf({ role, name });
    setNotice(null);
    if (!code || !representative || complete.isPending || blocked) return;
    complete.mutate(
      { token, code, representative },
      {
        intentKey: intent,
        onSuccess: (result) => {
          setState("success");
          onDone(result);
        },
        onError: (error) => {
          const why = publicFailureOf(error);
          // A refused code is a new attempt next time; an answer that never arrived replays the same one.
          if (why !== "offline" && why !== "other") intent.renew();
          if (why === "wrong_code") {
            setState("wrong");
            setAttempt((a) => a + 1);
            setMessage(t("oversight.handshake.public.code.wrong"));
            setCells("");
          } else if (why === "locked") onLocked();
          else if (why === "person") setProblems(["person"]);
          else if (why === "offline") setNotice("offline");
          else if (why === "fields") setNotice("fields");
          else if (why === "other") setNotice("other");
        },
      },
    );
  };

  return (
    <Panel title={t("oversight.handshake.public.confirm.title")}>
      <div className="space-y-5">
        <p className="text-sm text-muted">{t("oversight.handshake.public.confirm.why")}</p>
        {locked ? (
          <Notice kind="warning" role="alert" title={t("oversight.handshake.public.locked")}>
            {t("oversight.handshake.public.lockedWhy")}
          </Notice>
        ) : null}
        <CodeField
          attempt={attempt}
          description={t("oversight.handshake.public.code.hint")}
          errorMessage={message}
          format="000 000"
          label={t("oversight.handshake.public.code.label")}
          state={state}
          value={cells}
          onChange={(next) => {
            setCells(next);
            setState("idle");
          }}
        />
        <RepresentativeFields
          name={name}
          problems={problems}
          role={role}
          onName={(next) => {
            setName(next);
            setProblems([]);
          }}
          onRole={(next) => {
            setRole(next);
            setProblems([]);
          }}
        />
        <RateLimitNotice error={complete.error} />
        {notice ? (
          <Notice
            kind="danger"
            role="alert"
            title={t(
              notice === "offline"
                ? "oversight.write.offline"
                : notice === "fields"
                  ? "oversight.settings.error.invalid_argument"
                  : "oversight.handshake.public.error.generic",
            )}
          />
        ) : null}
        <div className="flex justify-end">
          <Button
            isDisabled={blocked || enteredCode(cells) === null}
            isPending={complete.isPending}
            size="sm"
            variant="primary"
            onPress={send}
          >
            {t("oversight.handshake.public.confirm.send")}
          </Button>
        </div>
      </div>
    </Panel>
  );
}

function Done({ result }: { result: PublicHandshakeResult }) {
  const { t } = useI18n();
  const { date, time } = useFmt();
  return (
    <div className="space-y-4">
      <Notice kind="success" role="status" title={t("oversight.handshake.public.done.title")}>
        <span className="inline-flex items-center gap-2">
          <CircleCheck aria-hidden className="size-4 shrink-0" />
          {t("oversight.handshake.public.done.at", {
            date: date(result.confirmedAt),
            time: time(result.confirmedAt),
          })}
        </span>
      </Notice>
      <VisitorCard authority={result.authority} inspector={result.inspector} kind={result.kind} />
      <p className="text-sm text-muted">{t("oversight.handshake.public.done.next")}</p>
    </div>
  );
}

export function PublicHandshakeScreen() {
  const { t } = useI18n();
  const { hash } = useLocation();
  // The token is read once and kept in the page; the address is cleaned at once, so it stays out of the history
  // entry, a screenshot of the address bar and a copied link. A new token in the address replaces the kept one.
  const [token, setToken] = useState<string | null>(() => tokenOfHash(hash));
  const fresh = tokenOfHash(hash);
  if (fresh !== null && fresh !== token) setToken(fresh);
  useEffect(() => {
    if (token !== null && hash)
      window.history.replaceState(
        window.history.state,
        "",
        `${window.location.pathname}${window.location.search}`,
      );
  }, [token, hash]);
  const [phase, setPhase] = useState<Phase>({ kind: "intro" });
  const [asked, setAsked] = useState<{ at: number; wait: number } | null>(null);
  const [locked, setLocked] = useState(false);
  return (
    <PublicFrame>
      <h1 className="type-section-title text-xl">{t("oversight.handshake.public.title")}</h1>
      {token === null ? (
        <Notice kind="warning" role="alert" title={t("oversight.handshake.public.noToken")}>
          {t("oversight.handshake.public.noTokenWhy")}
        </Notice>
      ) : phase.kind === "done" ? (
        <Done result={phase.result} />
      ) : (
        <>
          <p className="text-sm text-muted">{t("oversight.handshake.public.intro")}</p>
          <AskStep
            asked={asked}
            token={token}
            onAsked={(wait) => {
              setAsked({ at: Date.now(), wait });
              // A new code starts the tries again.
              setLocked(false);
              setPhase({ kind: "code" });
            }}
          />
          {phase.kind === "code" ? (
            <ConfirmStep
              locked={locked}
              token={token}
              onDone={(result) => setPhase({ kind: "done", result })}
              onLocked={() => setLocked(true)}
            />
          ) : null}
        </>
      )}
    </PublicFrame>
  );
}
