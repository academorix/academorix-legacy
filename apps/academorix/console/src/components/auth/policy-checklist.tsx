import {
  passwordChecklist,
  PLATFORM_PASSWORD_MINIMUM,
  type PasswordPolicy,
} from "@academorix/identity";
import { Check, Circle, ShieldCheck } from "@gravity-ui/icons";
import { Label, ProgressBar } from "@heroui/react";
import { useQuery } from "@tanstack/react-query";
import { clsx } from "clsx";

import { useI18n } from "@/components/i18n/i18n";
import { identity } from "@/functions/identity.function";

/*
 * The live password checklist (spec 044, Requirement 5.2): the effective rule's checks, ticked
 * as the person types. The breach check can only run on the server, so it is listed as "checked
 * when you continue". No composition rules — length, the common list and the breach check only.
 */

const PLATFORM: PasswordPolicy = { ...PLATFORM_PASSWORD_MINIMUM };

/**
 * The effective rule: the Platform Minimum, or — for a reset link — that account's strictest
 * academy rule from the identity service. Falls back to the platform rule while loading or
 * offline (the server enforces the real one either way).
 */
export function usePasswordPolicy(token?: string | null): PasswordPolicy {
  const q = useQuery({
    queryKey: ["identity", "password-policy", token ?? null],
    queryFn: () => identity.passwordPolicy(token ? { token } : undefined),
    enabled: Boolean(token),
    staleTime: 5 * 60_000,
    retry: false,
  });
  return q.data ?? PLATFORM;
}

/**
 * 0 nothing typed · 1 breaks a rule · 2 meets the rule · 3 comfortably over it · 4 a passphrase.
 * Length over the academy's minimum is what counts (no composition rules, spec 044); the breach
 * check is the server's.
 */
export function passwordStrength(policy: PasswordPolicy, password: string): 0 | 1 | 2 | 3 | 4 {
  const length = [...password].length;
  if (length === 0) return 0;
  if (passwordChecklist(policy, password).some((r) => !r.ok)) return 1;
  if (length >= Math.max(16, policy.minLength + 8)) return 4;
  return length >= policy.minLength + 4 ? 3 : 2;
}

const STRENGTH_COLOR = ["default", "danger", "warning", "success", "success"] as const;

export function PolicyChecklist({
  policy,
  password,
  id,
}: {
  policy: PasswordPolicy;
  password: string;
  /** For `aria-describedby` on the password input. */
  id?: string;
}) {
  const { t } = useI18n();
  const results = passwordChecklist(policy, password).filter(
    // "At most 128" only matters once it is broken.
    (r) => r.id !== "max_length" || !r.ok,
  );
  const strength = passwordStrength(policy, password);
  return (
    <div className="space-y-2" id={id}>
      <ProgressBar
        color={STRENGTH_COLOR[strength]}
        maxValue={4}
        minValue={0}
        value={strength}
        valueLabel={t(`auth.password.strength.${strength}`)}
      >
        <div className="flex items-center justify-between type-small">
          <Label>{t("auth.password.strength")}</Label>
          <ProgressBar.Output />
        </div>
        <ProgressBar.Track>
          <ProgressBar.Fill />
        </ProgressBar.Track>
      </ProgressBar>
      <p className="type-caption text-muted">{t("auth.password.rules")}</p>
      <ul className="space-y-1">
        {results.map((r) => (
          <li
            key={r.id}
            className={clsx(
              "flex items-center gap-2 type-small",
              r.ok ? "text-foreground" : "text-muted",
            )}
            data-ok={r.ok}
          >
            {r.ok ? (
              <Check aria-hidden className="size-4 shrink-0 text-success" />
            ) : (
              <Circle aria-hidden className="size-3.5 shrink-0" />
            )}
            <span>
              {t(`auth.password.rule.${r.id}`, { count: r.limit ?? 0 })}
              <span className="sr-only">
                {" — "}
                {t(r.ok ? "auth.password.met" : "auth.password.unmet")}
              </span>
            </span>
          </li>
        ))}
        <li className="flex items-center gap-2 type-small text-muted">
          <ShieldCheck aria-hidden className="size-4 shrink-0" />
          <span>{t("auth.password.rule.breach")}</span>
        </li>
      </ul>
    </div>
  );
}
