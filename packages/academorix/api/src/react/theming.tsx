import { useMutation, useQueryClient } from "@tanstack/react-query";

import type { MemberConfig } from "../config";
import { withIdempotencyKey } from "../endpoint-registry";
import { endpointKeys } from "../generated/query-keys";
import { newIdempotencyKey } from "../idempotency";
import {
  selectAcademyTheme,
  selectAppearance,
  withAcademyTheme,
  type BrandImportProposalWire,
  type ThemeDraftView,
  type TenantThemeInputWire,
  type TenantThemeView,
  type UserAppearanceWire,
} from "../theming";
import type { EndpointSpec } from "../endpoint-registry";
import { useApi } from "./api-context";
import { configKeys, useLoadedMemberConfig } from "./config";
import { useEndpointMutation } from "./endpoint-hooks";
import { optimisticUpdate } from "./optimistic";

/*
 * Spec 043 hooks: the academy theme and the member's appearance.
 *
 * `useTenantTheme` is for editors that need `canEdit`; `useMemberTheme` / `useMemberAppearance`
 * are selectors over Member Config for painting.
 *
 * Generated (ACA-183): the three reads (the academy theme, the member's appearance and the
 * Website editor's staged brand) come from `generated/hooks/theming.ts` (`pnpm gen:hooks`;
 * resource "theming" in services/endpoints.json, the "theming" domain of hooks.config.json).
 *
 * Stays here, with its reason: every write puts its answer into the cache or the Member Config at
 * once (`setQueryData`, an optimistic appearance), which a generated write, a plain refresh, cannot;
 * the two brand imports declare no invalidation (nothing is saved).
 */

export const themingKeys = {
  tenant: endpointKeys.theming.tenantTheme(),
  appearance: endpointKeys.theming.myAppearance(),
  /** Under "theming": a brand that goes live with a website Publish refreshes it too. */
  draft: endpointKeys.theming.themeDraft(),
};

export { useMyAppearance, useTenantTheme, useThemeDraft } from "../generated/hooks/theming";

/** The active academy's theme from Member Config (for painting, not editing). */
export function useMemberTheme() {
  return selectAcademyTheme(useLoadedMemberConfig());
}

/** The member's saved appearance from Member Config. */
export function useMemberAppearance() {
  return selectAppearance(useLoadedMemberConfig());
}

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
      // The Member Config carries the academy theme too (spec 042). Nothing refetches it (its
      // query is read-only, `useLoadedMemberConfig`), so an invalidation alone leaves the shell
      // on the old theme until a reload: write the saved theme into the cached config now.
      qc.setQueryData<MemberConfig>(configKeys.member, (m) => withAcademyTheme(m, view.theme));
      void qc.invalidateQueries({ queryKey: configKeys.member });
    },
  });
};

/**
 * Read the brand on the academy's public website as a PROPOSAL (owners / admins; plan 2026-11-11
 * item 12). Nothing is saved and no query is invalidated: the page shows the proposal and applies
 * what the person keeps with `useSaveTenantTheme`. Off unless the operator turned
 * `branding.import.contextDev` on (off: the call fails `not_found`; hide the entry point then).
 */
export const useBrandImportPreview = () =>
  useEndpointMutation(
    brandImportPreview,
    (api, input: { website: string; idempotencyKey: string }): Promise<BrandImportProposalWire> =>
      api.brandImportPreview(input),
  );

const brandImportPreview: EndpointSpec = {
  resource: "brandImport",
  op: "action",
  method: "POST",
};

/**
 * Copy the website's logo into the academy's own files, from the server (safety finding #26):
 * answers the stored file id for `useSaveTenantTheme`. The browser never opens the provider's
 * logo address. Fails `failed_precondition` when the logo can't be copied (offer the upload).
 */
export const useBrandImportLogo = () =>
  useEndpointMutation(
    brandImportLogo,
    (api, input: { website: string; idempotencyKey: string }): Promise<{ fileId: string }> =>
      api.brandImportLogo(input),
  );

const brandImportLogo: EndpointSpec = {
  resource: "brandImport",
  op: "action",
  method: "POST",
};

/** Save the member's appearance; the cache updates at once so the UI never waits. */
export const useSaveMyAppearance = () => {
  const api = useApi();
  const qc = useQueryClient();
  type Input = { mode?: string; preset?: string; textSize?: string; idempotencyKey?: string };
  return useMutation({
    mutationFn: (input: Input) =>
      api.saveMyAppearance({
        ...input,
        idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
      }),
    ...optimisticUpdate(qc, [themingKeys.appearance, configKeys.member], (input: Input) => {
      const prev = qc.getQueryData<{ appearance: UserAppearanceWire | null }>(
        themingKeys.appearance,
      );
      const prevConfig = qc.getQueryData<MemberConfig>(configKeys.member);
      const appearance = {
        ...(prev?.appearance ?? {
          mode: "system",
          preset: "academy",
          textSize: "md",
          updatedAt: "",
        }),
        ...(input.mode ? { mode: input.mode } : {}),
        ...(input.preset ? { preset: input.preset } : {}),
        ...(input.textSize ? { textSize: input.textSize } : {}),
      };
      qc.setQueryData(themingKeys.appearance, { appearance });
      if (prevConfig)
        qc.setQueryData<MemberConfig>(configKeys.member, { ...prevConfig, appearance });
    }),
    onSuccess: (r) => {
      qc.setQueryData(themingKeys.appearance, r);
      void qc.invalidateQueries({ queryKey: ["config", "member"] });
    },
  });
};

/**
 * Stage a brand for the next website Publish. The answer replaces the cached draft; nothing
 * else changes until Publish (the console, app, emails and invoices keep the live brand).
 * `aborted` = the Branding page saved in between: reload the draft.
 */
export const useStageThemeDraft = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      theme: TenantThemeInputWire;
      baseVersion: number;
      idempotencyKey?: string;
    }) => api.stageThemeDraft(withIdempotencyKey(input)),
    onSuccess: (view: ThemeDraftView) => qc.setQueryData(themingKeys.draft, view),
  });
};

/** Discard the staged brand (the published one applies again in the editor). */
export const useDiscardThemeDraft = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { idempotencyKey?: string } = {}) =>
      api.discardThemeDraft(withIdempotencyKey(input)),
    onSuccess: (view: ThemeDraftView) => qc.setQueryData(themingKeys.draft, view),
  });
};
