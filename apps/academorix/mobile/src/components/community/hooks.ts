import type { CommunityPostView } from "@academorix/api";
import { useCommunityHome, useSetReaction } from "@academorix/api/react";
import type { CommunityReactionSummary } from "@academorix/domain";
import { COMMUNITY_QUICK_REACTIONS } from "@academorix/domain";
import { useScopeLabel, useScopeLevels } from "@academorix/tenancy";
import type { UseQueryResult } from "@tanstack/react-query";
import { router } from "expo-router";
import { useCallback, useMemo } from "react";

import { toastFailure } from "@/src/components/commerce/feedback";
import { expandAudiencePaths } from "@/src/functions/audience-paths.function";
import { playCommunitySound } from "@/src/functions/community-sound.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useToast } from "@/src/functions/toast.function";

/** Name and level word of an audience path, from the academy's own scope tree. */
export function useAudienceInfo() {
  const { scopes } = useScopeLevels();
  const label = useScopeLabel();
  return useCallback(
    (path: string): { name: string; level: string } => {
      const node = scopes.find((s) => s.path === path);
      return node ? { name: node.name, level: label(node.type) } : { name: path, level: "" };
    },
    [scopes, label],
  );
}

const NO_PATHS: readonly string[] = [];

/** Every node of the academy at or under the paths I may post / go live to, in tree order. */
export function useReachableAudiences(paths: readonly string[] | undefined): string[] {
  const { scopes } = useScopeLevels();
  const given = paths ?? NO_PATHS;
  return useMemo(
    () => expandAudiencePaths(given, scopes as readonly { path: string; status?: string }[]),
    [scopes, given],
  );
}

/**
 * Before the first post or comment, a member who has not accepted the current rules sees them.
 * `guard(run)` runs `run` only once they are accepted (or when the answer is not loaded yet:
 * the server refuses anything it should).
 */
export function useRulesGate() {
  const home = useCommunityHome();
  return useCallback(
    (run: () => void) => {
      if (home.data && !home.data.rulesAccepted) {
        router.push("/community/rules");
        return;
      }
      run();
    },
    [home.data],
  );
}

export const myReaction = (reactions: readonly CommunityReactionSummary[]) =>
  reactions.find((r) => r.mine)?.emoji ?? null;

/** Set, change or remove (same emoji again) my reaction on a post, comment or live session. */
export function useReact() {
  const { t } = useI18n();
  const { toast } = useToast();
  const set = useSetReaction();
  const home = useCommunityHome();
  const quick = home.data?.quickReactions[0] ?? COMMUNITY_QUICK_REACTIONS[0];
  const react = useCallback(
    (
      targetType: "post" | "comment" | "live",
      targetId: string,
      emoji: string,
      reactions: readonly CommunityReactionSummary[],
      opts: { onlyAdd?: boolean; strong?: boolean } = {},
    ) => {
      const mine = myReaction(reactions);
      if (opts.onlyAdd && mine === emoji) return;
      void Haptics.impactAsync(
        opts.strong ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light,
      );
      playCommunitySound("react");
      set
        .mutateAsync({ targetType, targetId, emoji: mine === emoji ? null : emoji })
        .catch((e: unknown) => {
          toastFailure(toast, t("mobile.feedback.wentWrong"), e);
        });
    },
    [set, t, toast],
  );
  const quickAll: readonly string[] = home.data?.quickReactions ?? COMMUNITY_QUICK_REACTIONS;
  return { react, quick, quickAll, pending: set.isPending };
}

export const targetOfPost = (p: Pick<CommunityPostView, "kind">) =>
  p.kind === "story" ? ("story" as const) : ("post" as const);

/**
 * `QueryState` takes a `UseQueryResult`; an infinite query has the same loading / error / refetch
 * surface it reads (`data`, `isError`, `error`, `fetchStatus`, `refetch`), so it is passed as one.
 */
export const asQuery = <T>(q: unknown) => q as UseQueryResult<T>;
