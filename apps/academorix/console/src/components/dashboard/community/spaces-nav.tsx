import { useCommunitySpaces } from "@academorix/api/react";
import { Skeleton } from "@heroui/react";
import { clsx } from "clsx";
import { Link } from "react-router";

import { useT } from "@/components/i18n/i18n";

import { useAudienceInfo, useCommunityOn } from "./kit";
import { spaceDepth, spaceHref } from "./spaces-model";

/*
 * The member's spaces (ACA-881): the scope nodes inside their reach, as the server lists them (a
 * coach their team and the nodes above it, a family their children's teams and above, an owner every
 * node), in tree order. Beside the feed from 1100 px as an indented list; above it as a row of pills
 * on narrower screens. Each opens the space's page; the current one carries `aria-current`.
 */

export function SpacesNav({
  variant,
  current,
}: {
  variant: "rail" | "row";
  /** The space whose page this is, if any. */
  current?: string;
}) {
  const t = useT();
  const q = useCommunitySpaces(useCommunityOn());
  const info = useAudienceInfo();
  const spaces = q.data ?? [];
  const byPath = new Map(spaces.map((s) => [s.scopePath, s]));

  if (q.isPending)
    return variant === "rail" ? (
      <div aria-busy="true" aria-label={t("console.community.spaces.loading")} role="status">
        <Skeleton className="mb-3 h-3 w-1/2" />
        {[0, 1, 2, 3].map((n) => (
          <Skeleton key={n} className="mb-2 h-8 w-full" />
        ))}
      </div>
    ) : null;
  // A failed list or an empty one leaves the feed as it is: the spaces are a way in, not the content.
  if (spaces.length === 0) return null;

  if (variant === "row")
    return (
      <nav aria-label={t("console.community.spaces.title")}>
        <ul className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
          {spaces.map((s) => {
            const here = s.scopePath === current;
            return (
              <li key={s.scopePath} className="shrink-0">
                <Link
                  aria-current={here ? "page" : undefined}
                  className={clsx(
                    "type-small inline-flex min-h-9 items-center gap-1 rounded-full border px-3 whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-focus focus-visible:outline-none",
                    here
                      ? "border-separator bg-accent-soft font-semibold!"
                      : "border-separator bg-surface hover:bg-surface-secondary",
                  )}
                  to={spaceHref(s.scopePath)}
                >
                  <bdi>{s.label}</bdi>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    );

  return (
    <nav aria-label={t("console.community.spaces.title")} className="sticky top-4">
      <h2 className="type-label mb-2 text-muted">{t("console.community.spaces.title")}</h2>
      <ul className="space-y-1">
        {spaces.map((s) => {
          const here = s.scopePath === current;
          const level = info(s.scopePath).level;
          return (
            <li key={s.scopePath}>
              <Link
                aria-current={here ? "page" : undefined}
                className={clsx(
                  "flex min-h-9 items-center gap-2 rounded-control px-2 py-1.5 transition-colors focus-visible:ring-2 focus-visible:ring-focus focus-visible:outline-none",
                  here ? "bg-accent-soft font-semibold" : "hover:bg-surface-secondary",
                )}
                style={{ paddingInlineStart: `${0.5 + spaceDepth(s, byPath) * 0.75}rem` }}
                to={spaceHref(s.scopePath)}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate">
                    <bdi>{s.label}</bdi>
                  </span>
                  {level ? <span className="type-caption block text-muted">{level}</span> : null}
                </span>
                {s.following ? (
                  <span className="type-caption shrink-0 text-muted">
                    {t("console.community.space.followingShort")}
                  </span>
                ) : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
