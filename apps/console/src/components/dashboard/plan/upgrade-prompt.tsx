import { isPlanLimitError, isReadOnlyError, planLimitKind } from "@academorix/api";
import type { PlanLimitKind } from "@academorix/domain";
import { ArrowUpRightFromSquare, Rocket } from "@gravity-ui/icons";
import { Button, Link } from "@heroui/react";
import { useNavigate } from "react-router";

import { useT } from "@/lib/i18n";
import { landingUrl } from "@/lib/landing";

import { isHttpError } from "../refine/http-error";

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
    <div
      className="flex flex-col gap-3 rounded-md border border-warning/40 bg-warning-soft p-4 text-warning-soft-foreground sm:flex-row sm:items-start"
      data-testid="upgrade-prompt"
      role="alert"
    >
      <Rocket aria-hidden className="mt-0.5 size-5 shrink-0" />
      <div className="min-w-0 flex-1 space-y-1">
        <p className="font-semibold">
          {t(readOnly ? "console.plan.readOnly.title" : "console.plan.limit.title")}
        </p>
        <p className="type-small">{message}</p>
        <div className="flex flex-wrap items-center gap-3 pt-2">
          <Button size="sm" onPress={() => void navigate("/settings/plan")}>
            {t("console.plan.limit.seePlans")}
          </Button>
          <Link
            className="type-small inline-flex items-center gap-1"
            href={landingUrl("/pricing")}
            rel="noopener"
            target="_blank"
          >
            {t("console.plan.limit.comparePlans")}
            <ArrowUpRightFromSquare aria-hidden className="size-3.5 rtl:-scale-x-100" />
          </Link>
        </div>
      </div>
    </div>
  );
}
