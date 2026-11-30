import { useBootstrapConfig } from "@academorix/api/react";
import { useMemo } from "react";

import { workspaceSlugOf } from "@/src/functions/academy-address.function";
import { APP_PLATFORM, APP_VERSION } from "@/src/functions/remote-config.function";

/**
 * The public branding an academy address resolves to before sign-in (spec 057 V.32), from the
 * bootstrap `workspace` hint. Without a valid slug the input is the config gate's own, so the
 * query is served from its cache and `academy` stays null — no extra request.
 */
export function useAcademyHint(slug: string | null | undefined) {
  const workspace = slug ? workspaceSlugOf(slug) : null;
  const input = useMemo(
    () => ({
      platform: APP_PLATFORM,
      version: APP_VERSION,
      ...(workspace ? { hint: { workspace } } : {}),
    }),
    [workspace],
  );
  const q = useBootstrapConfig(input);
  return { ...q, academy: workspace ? (q.data?.academy ?? null) : null };
}
