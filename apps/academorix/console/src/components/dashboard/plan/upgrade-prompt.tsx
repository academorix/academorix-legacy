import { ExternalLink } from "@/components/platform/external-link";
import { isPlanLimitError, isReadOnlyError, planLimitKind } from "@academorix/api";
import type { PlanLimitKind } from "@academorix/domain";
import { Rocket } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useNavigate } from "react-router";

import { useT } from "@/components/i18n/i18n";
import { landingUrl } from "@/functions/landing.function";

import { isHttpError } from "../refine";
import { Notice } from "@/components/platform";

/*
 * The academy's Academorix plan refused a write — a limit (a 3rd branch in the trial, a 4th
 * staff login on Starter) or the read-only state after the 15-day trial ended: a "choose a
 * plan" prompt instead of a plain error. Works for an `ApiError` from a hook and for the
 * Refine `HttpError` a data-provider write rethrows (`planLimit` rides along on it).
 */

/** The limit that refused `e`, or null when it was some other failure. */
export function planLimitOf(e: unknown): PlanLimitKind | null {
  if (isPlanLimitError(e)) return planLimitKind(e);
  if (isHttpError(e) && "planLimit" in e && e.planLimit) return e.planLimit;
  return null;
}

/** Whether `e` was refused because the academy is read-only (its trial ended, no plan yet). */
export function isReadOnlyFailure(e: unknown): boolean {
  return isReadOnlyError(e) || (isHttpError(e) && "readOnly" in e && e.readOnly === true);
}

/** Whether `e` is a plan refusal: a limit (kind known or not) or the read-only state. */
export function isPlanLimitFailure(e: unknown): boolean {
  return isPlanLimitError(e) || planLimitOf(e) !== null || isReadOnlyFailure(e);
}

export function UpgradePrompt({
  message,
  readOnly = false,
}: {
  message: string;
  readOnly?: boolean;
}) {
  const t = useT();
  const navigate = useNavigate();
  return (
    <Notice
      data-testid="upgrade-prompt"
      icon={Rocket}
      kind="warning"
      role="alert"
      title={t(readOnly ? "console.plan.readOnly.title" : "console.plan.limit.title")}
    >
      <p>{message}</p>
      <div className="flex flex-wrap items-center gap-3 pt-2">
        <Button size="sm" onPress={() => void navigate("/settings/plan")}>
          {t("console.plan.limit.seePlans")}
        </Button>
        <ExternalLink className="type-small" href={landingUrl("/pricing")}>
          {t("console.plan.limit.comparePlans")}
        </ExternalLink>
      </div>
    </Notice>
  );
}
