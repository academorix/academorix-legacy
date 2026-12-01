import type { AcademyAiCreditMember } from "@academorix/api";
import { useAcademyAiCredits, useMyAiCredits, useSetMemberAiCap } from "@academorix/api/react";
import { Button, Description, Input, Label, ProgressBar, TextField } from "@heroui/react";
import { useState } from "react";

import { AiMark } from "@/components/platform/ai-mark";
import { errorSentence, notify } from "@/components/platform/notify";
import { useT } from "@/components/i18n/i18n";

import { formatDate, formatNumber } from "../format";
import { MyAiChannelUsage } from "./ai-channel-usage";

/*
 * Settings → AI, credits (ADR 0038, plan ai-full-scope §8): "My usage" for everyone and, for
 * owners / admins (the server's `canManage`), the academy's month — by feature, by member (names
 * from identity, read per request) and each member's cap, which an owner can change here. Every
 * figure is the server's ledger. Shown only while `ai.credits.tokenPriced` is on (the server's
 * `tokenPriced`); off, the page is exactly as before.
 */

export function AiCreditsCards({ canManage }: { canManage: boolean }) {
  const me = useMyAiCredits();
  if (!me.data?.tokenPriced) return null;
  return (
    <>
      <MyCredits />
      <MyAiChannelUsage />
      {canManage ? <AcademyCredits /> : null}
    </>
  );
}

/** My usage (also the Sidekick settings' Usage tab). */
export function MyCredits() {
  const t = useT();
  const me = useMyAiCredits();
  if (!me.data) return null;
  const m = me.data;
  const of = m.allowance;
  return (
    <section
      aria-labelledby="ai-credits-me"
      className="space-y-2 rounded-surface border border-separator px-4 py-3"
      data-testid="ai-credits-me"
    >
      <h2 className="flex items-center gap-1.5 font-semibold" id="ai-credits-me">
        <AiMark size={16} />
        {t("console.ai.credits.me.title")}
      </h2>
      {of !== null && m.remaining !== null ? (
        <ProgressBar
          aria-label={t("console.ai.credits.me.title")}
          maxValue={of}
          value={Math.max(0, of - m.remaining)}
        >
          <Label>
            {t("console.ai.credits.left", {
              remaining: formatNumber(m.remaining),
              allowance: formatNumber(of),
            })}
          </Label>
          <ProgressBar.Track>
            <ProgressBar.Fill />
          </ProgressBar.Track>
        </ProgressBar>
      ) : (
        <p className="type-small">{t("console.ai.credits.noLimit")}</p>
      )}
      <p className="type-small text-muted">
        {t("console.ai.credits.me.used", { used: formatNumber(m.used) })} ·{" "}
        {t("console.ai.credits.resets", { date: formatDate(m.resetsAt) })}
      </p>
      {m.nearCap ? (
        <p className="type-small" role="status">
          {t("console.ai.credits.nearCap")}
        </p>
      ) : null}
    </section>
  );
}

/** The academy's month: by feature, by member, limits (owners / admins; also the Sidekick drawer). */
export function AcademyCredits() {
  const t = useT();
  const q = useAcademyAiCredits();
  if (!q.data) return null;
  const a = q.data;
  return (
    <section
      aria-labelledby="ai-credits-academy"
      className="space-y-3 rounded-surface border border-separator px-4 py-3"
      data-testid="ai-credits-academy"
    >
      <div className="space-y-1">
        <h2 className="flex items-center gap-1.5 font-semibold" id="ai-credits-academy">
          <AiMark size={16} />
          {t("console.ai.credits.academy.title")}
        </h2>
        <p className="type-small text-muted">
          {t("console.ai.credits.academy.used", { used: formatNumber(a.used) })}
          {a.allowance !== null
            ? ` · ${t("console.ai.credits.academy.allowance", { allowance: formatNumber(a.allowance) })}`
            : ""}
          {a.topUpsLeft > 0
            ? ` · ${t("console.ai.credits.academy.topUps", { count: a.topUpsLeft })}`
            : ""}
          {` · ${t("console.ai.credits.resets", { date: formatDate(a.resetsAt) })}`}
        </p>
      </div>

      {a.byCapability.length > 0 ? (
        <div className="space-y-1">
          <h3 className="type-small font-semibold">{t("console.ai.credits.academy.byFeature")}</h3>
          <ul className="type-small space-y-0.5">
            {a.byCapability.map((c) => (
              <li key={c.capability} className="flex justify-between gap-2">
                <code dir="ltr">{c.capability}</code>
                <span className="tabular-nums">{formatNumber(c.credits)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="space-y-1">
        <h3 className="type-small font-semibold">{t("console.ai.credits.academy.byMember")}</h3>
        <p className="type-small text-muted">
          {a.memberCap
            ? t("console.ai.credits.academy.memberCap", { cap: formatNumber(a.memberCap) })
            : t("console.ai.credits.academy.noMemberCap")}
        </p>
        {a.byMember.length === 0 ? (
          <p className="type-small text-muted">{t("console.ai.credits.academy.noMembers")}</p>
        ) : (
          <ul className="divide-y divide-separator">
            {a.byMember.map((m) => (
              <MemberRow key={m.userId} member={m} />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function MemberRow({ member }: { member: AcademyAiCreditMember }) {
  const t = useT();
  const set = useSetMemberAiCap();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(member.cap === null ? "" : String(member.cap));
  const parsed = value.trim() === "" ? 0 : Number(value);
  const invalid = !Number.isInteger(parsed) || parsed < 0;
  const name = member.name || t("console.ai.credits.academy.unnamed");
  const save = (cap: number | null) =>
    set.mutate(
      { userId: member.userId, cap },
      {
        onSuccess: () => {
          setEditing(false);
          notify.success(t("console.ai.credits.academy.capSaved"));
        },
        onError: (e) => notify.danger(errorSentence(e)),
      },
    );
  return (
    <li className="space-y-2 py-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium">{name}</span>
        <span className="type-small tabular-nums text-muted">
          {member.cap === null
            ? t("console.ai.credits.academy.memberUsedNoCap", {
                used: formatNumber(member.credits),
              })
            : t("console.ai.credits.academy.memberUsed", {
                used: formatNumber(member.credits),
                cap: formatNumber(member.cap),
              })}
          {member.override ? ` · ${t("console.ai.credits.academy.ownCap")}` : ""}
        </span>
        {editing ? null : (
          <Button
            aria-label={t("console.ai.credits.academy.editCapOf", { name })}
            className="min-h-11 sm:min-h-9"
            size="sm"
            variant="secondary"
            onPress={() => setEditing(true)}
          >
            {t("console.ai.credits.academy.editCap")}
          </Button>
        )}
      </div>
      {editing ? (
        <div className="flex flex-wrap items-end gap-2">
          <TextField isInvalid={invalid} value={value} onChange={setValue}>
            <Label>{t("console.ai.credits.academy.capLabel", { name })}</Label>
            <Input inputMode="numeric" />
            <Description>{t("console.ai.credits.academy.capHint")}</Description>
          </TextField>
          <Button
            className="min-h-11 sm:min-h-9"
            isDisabled={invalid}
            isPending={set.isPending}
            size="sm"
            onPress={() => save(parsed)}
          >
            {t("console.ai.credits.academy.saveCap")}
          </Button>
          {member.override ? (
            <Button
              className="min-h-11 sm:min-h-9"
              isPending={set.isPending}
              size="sm"
              variant="secondary"
              onPress={() => save(null)}
            >
              {t("console.ai.credits.academy.useAcademyCap")}
            </Button>
          ) : null}
          <Button
            className="min-h-11 sm:min-h-9"
            size="sm"
            variant="tertiary"
            onPress={() => setEditing(false)}
          >
            {t("console.ai.credits.academy.cancel")}
          </Button>
        </div>
      ) : null}
    </li>
  );
}
