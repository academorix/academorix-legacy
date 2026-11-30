import { ArrowRotateRight, ArrowUpRightFromSquare } from "@gravity-ui/icons";
import { EmptyState } from "@heroui-pro/react/empty-state";
import { Button, buttonVariants, Link, Skeleton } from "@heroui/react";

import { requestIdOf } from "@academorix/api";
import { useOpsRosterAdmins } from "@academorix/api/react";

import { useI18n } from "@/components/i18n/i18n";
import { accessMailto } from "@/functions/website-access.function";

import { ArrowLink } from "./arrow-link";
import { Spot } from "./spot";

/*
 * The states the Website pages share (boards: loading keeps the shape of the page, an error says
 * nothing was changed and offers Try again and Platform health, no permission names the missing
 * capability and the way back). The wording differs per page, so the page passes its keys' words.
 */

export function LoadFailed({
  title,
  error,
  onRetry,
}: {
  title: string;
  error: unknown;
  onRetry: () => void;
}) {
  const { t } = useI18n();
  const id = requestIdOf(error);
  return (
    <EmptyState role="alert">
      <EmptyState.Header>
        <EmptyState.Media>
          <Spot name="error" />
        </EmptyState.Media>
        <EmptyState.Title>{title}</EmptyState.Title>
        <EmptyState.Description>
          {id ? t("ops.website.errorBodyId", { id }) : t("ops.website.errorBody")}
        </EmptyState.Description>
      </EmptyState.Header>
      <EmptyState.Content>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Button size="sm" variant="secondary" onPress={onRetry}>
            <ArrowRotateRight aria-hidden className="size-4 rtl:-scale-x-100" />
            {t("ops.state.retry")}
          </Button>
          <ArrowLink to="/health">{t("ops.website.platformHealth")}</ArrowLink>
        </div>
      </EmptyState.Content>
    </EmptyState>
  );
}

/** A roster administrator as the screen reads one: the name, and an address when the server gives it. */
interface RosterAdmin {
  name: string;
  email?: string | null;
}

/**
 * The operator's roster has no website capability (a deep link, or the capability was removed).
 * Board: "Ask <name> for access" and "Back to Health". The name is the roster's first
 * administrator (oldest first), and the button opens a mail to them; without an address the
 * button is not offered (a dead button helps nobody) and the name is said as a line.
 */
export function NoWebsiteAccess({ title }: { title: string }) {
  const { t, format } = useI18n();
  const admins = useOpsRosterAdmins();
  const list: readonly RosterAdmin[] = admins.data?.admins ?? [];
  const first = list[0];
  const others = list.slice(1).map((a) => a.name);
  return (
    <EmptyState role="status">
      <EmptyState.Header>
        <EmptyState.Media>
          <Spot name="security" />
        </EmptyState.Media>
        <EmptyState.Title>{title}</EmptyState.Title>
        <EmptyState.Description>{t("ops.website.noAccessBody")}</EmptyState.Description>
      </EmptyState.Header>
      <EmptyState.Content>
        <div className="flex flex-wrap items-center justify-center gap-3">
          {first?.email ? (
            <Link
              className={`${buttonVariants({ size: "sm", variant: "outline" })} gap-2`}
              href={accessMailto(
                first.email,
                t("ops.website.askMailSubject"),
                t("ops.website.askMailBody", { name: first.name }),
              )}
            >
              {t("ops.website.askFor", { names: first.name })}
              {/* The mail leaves Ops: the external mark after the words, and what it does said aloud. */}
              <ArrowUpRightFromSquare aria-hidden className="size-3.5 shrink-0 rtl:-scale-x-100" />
              <span className="sr-only">{t("ops.website.askOpensMail")}</span>
            </Link>
          ) : first ? (
            <p className="type-small font-semibold">
              {t("ops.website.askFor", { names: first.name })}
            </p>
          ) : null}
          <ArrowLink to="/health">{t("ops.website.backToHealth")}</ArrowLink>
        </div>
        {others.length > 0 ? (
          <p className="mt-3 type-caption text-muted">
            {t("ops.website.askOthers", { names: format.list(others, "disjunction") })}
          </p>
        ) : null}
      </EmptyState.Content>
    </EmptyState>
  );
}

/** Loading: the list and the editor keep their shape. */
export function WordsSkeleton() {
  const { t } = useI18n();
  return (
    <div
      aria-busy="true"
      aria-label={t("ops.words.reading")}
      className="grid gap-4 lg:grid-cols-[minmax(360px,5fr)_7fr]"
      role="status"
    >
      <div className="space-y-3 rounded-surface border border-separator bg-surface p-4">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-10 w-full rounded-control" />
        ))}
      </div>
      <div className="space-y-3">
        <Skeleton className="h-64 w-full rounded-surface" />
        <Skeleton className="h-36 w-full rounded-surface" />
      </div>
    </div>
  );
}

/** Loading the template cards. */
export function TemplatesSkeleton() {
  const { t } = useI18n();
  return (
    <div
      aria-busy="true"
      aria-label={t("ops.templates.reading")}
      className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3"
      role="status"
    >
      {Array.from({ length: 6 }, (_, i) => (
        <Skeleton key={i} className="h-72 w-full rounded-surface" />
      ))}
    </div>
  );
}
