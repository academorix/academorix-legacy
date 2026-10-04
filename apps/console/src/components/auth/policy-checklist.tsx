import {
  passwordChecklist,
  PLATFORM_PASSWORD_MINIMUM,
  type PasswordPolicy,
} from "@academorix/identity";
import { Check, Circle, ShieldCheck } from "@gravity-ui/icons";
import { useQuery } from "@tanstack/react-query";
import { clsx } from "clsx";

import { useI18n } from "@/lib/i18n";
import { identity } from "@/lib/identity";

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
  return (
    <div className="space-y-1.5" id={id}>
      <p className="type-caption text-muted">{t("auth.password.rules")}</p>
      <ul className="space-y-1">
        {results.map((r) => (
          <li
            key={r.id}
            className={clsx(
              "flex items-center gap-2 text-sm",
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
        <li className="flex items-center gap-2 text-sm text-muted">
          <ShieldCheck aria-hidden className="size-4 shrink-0" />
          <span>{t("auth.password.rule.breach")}</span>
        </li>
      </ul>
    </div>
  );
}
