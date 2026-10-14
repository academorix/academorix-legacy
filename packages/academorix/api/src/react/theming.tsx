import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { MemberConfig } from "../config";
import { newIdempotencyKey } from "../idempotency";
import {
  selectAcademyTheme,
  selectAppearance,
  type TenantThemeInputWire,
  type TenantThemeView,
  type UserAppearanceWire,
} from "../theming";
import { useApi } from "./api-context";
import { configKeys, useLoadedMemberConfig } from "./config";

/*
 * Spec 043 hooks: the academy theme and the member's appearance.
 *
 * `useTenantTheme` is for editors that need `canEdit`; `useMemberTheme` / `useMemberAppearance`
 * are selectors over Member Config for painting.
 */

export const themingKeys = {
  tenant: ["theming", "tenant"] as const,
  appearance: ["theming", "appearance"] as const,
};

/** The active academy's theme from Member Config (for painting, not editing). */
export function useMemberTheme() {
  return selectAcademyTheme(useLoadedMemberConfig());
}

/** The member's saved appearance from Member Config. */
export function useMemberAppearance() {
  return selectAppearance(useLoadedMemberConfig());
}

/** The active academy's theme (any member). */
export const useTenantTheme = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: themingKeys.tenant,
    queryFn: () => api.tenantTheme(),
    enabled,
    staleTime: 60_000,
  });
};

/** Save or reset (`theme: null`) the academy theme. Owners / admins. */
export const useSaveTenantTheme = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { theme: TenantThemeInputWire | null; idempotencyKey?: string }) =>
      api.saveTenantTheme({
        theme: input.theme,
        idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
      }),
    onSuccess: (view: TenantThemeView) => {
      qc.setQueryData(themingKeys.tenant, view);
      // The tenancy snapshot carries the logo / brand colour the switchers show.
      void qc.invalidateQueries({ queryKey: ["tenant"] });
      // The Member Config carries the academy theme too (spec 042).
      void qc.invalidateQueries({ queryKey: ["config", "member"] });
    },
  });
};

/** The member's saved appearance (null until they choose one). */
export const useMyAppearance = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: themingKeys.appearance,
    queryFn: () => api.myAppearance(),
    enabled,
    staleTime: 5 * 60_000,
  });
};

/** Save the member's appearance; the cache updates at once so the UI never waits. */
export const useSaveMyAppearance = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      mode?: string;
      preset?: string;
      textSize?: string;
      idempotencyKey?: string;
    }) =>
      api.saveMyAppearance({
        ...input,
        idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
      }),
    onMutate: (input) => {
      const prev = qc.getQueryData<{ appearance: UserAppearanceWire | null }>(
        themingKeys.appearance,
      );
      const prevConfig = qc.getQueryData<MemberConfig>(configKeys.member);
      const base = prev?.appearance ?? {
        mode: "system",
        preset: "academy",
        textSize: "md",
        updatedAt: "",
      };
      qc.setQueryData(themingKeys.appearance, {
        appearance: {
          ...base,
          ...(input.mode ? { mode: input.mode } : {}),
          ...(input.preset ? { preset: input.preset } : {}),
          ...(input.textSize ? { textSize: input.textSize } : {}),
        },
      });
      if (prevConfig) {
        qc.setQueryData<MemberConfig>(configKeys.member, {
          ...prevConfig,
          appearance: {
            ...base,
            ...(input.mode ? { mode: input.mode } : {}),
            ...(input.preset ? { preset: input.preset } : {}),
            ...(input.textSize ? { textSize: input.textSize } : {}),
          },
        });
      }
      return { prev, prevConfig };
    },
    onError: (_e, _input, ctx) => {
      if (ctx?.prev) qc.setQueryData(themingKeys.appearance, ctx.prev);
      if (ctx?.prevConfig) qc.setQueryData(configKeys.member, ctx.prevConfig);
    },
    onSuccess: (r) => {
      qc.setQueryData(themingKeys.appearance, r);
      void qc.invalidateQueries({ queryKey: ["config", "member"] });
    },
  });
};
