import { useBootstrapConfig } from "@academorix/api/react";
import { useMemo } from "react";

import { inviteAcademySlug } from "./invite-flow.function";
import { APP_VERSION } from "./remote-config.function"; // the semver bootstrap expects, not the build label
import { currentCustomDomainHint, currentWorkspaceHint } from "./workspace-host.function";

/*
 * Academy Context for the authentication screens (spec 044, Requirement 2.6 / 3.3): when the
 * page is opened with a Workspace Hint (`<slug>.academorix.com`, `?workspace=`, a verified custom
 * domain) or an
 * invite link, the brand panel shows that academy's logo, name and colour instead of the product
 * carousel.
 *
 * The branding is the public `academy` section of the bootstrap payload (spec 042) — the same
 * query the config gate runs, so it is one request. The hint is presentation only: it never
 * chooses the tenant (the session does, after a membership check), and an unknown or hidden
 * academy answers `academy: null` — the product carousel, nothing disclosed.
 */

export interface AuthAcademy {
  id: string;
  slug: string;
  name: string;
  /** Public (https) logos per background slot (#16); either may be null. */
  logo: { light: string | null; dark: string | null };
  /** The academy's brand colour (hex). Used as an accent only — never under text. */
  brandColor: string | null;
}

const HEX = /^#[0-9a-f]{6}$/i;

/** The Academy Context for this page, or null. */
export function useAuthAcademy(): AuthAcademy | null {
  // An opened staff invite brands by its academy's public slug, which the server answered
  // (ACA-2144); the invite itself is never a hint.
  const workspace = currentWorkspaceHint() ?? inviteAcademySlug();
  const host = currentCustomDomainHint();
  const input = useMemo(
    () => ({ platform: "web" as const, version: APP_VERSION, hint: { workspace, host } }),
    [workspace, host],
  );
  const a = useBootstrapConfig(input).data?.academy;
  return useMemo(() => {
    if (!a) return null;
    const https = (v: string | null | undefined) => (v?.startsWith("https://") ? v : null);
    const color = a.theme?.brandColor ?? null;
    return {
      id: a.id,
      slug: a.slug,
      name: a.name,
      logo: { light: https(a.logo.light), dark: https(a.logo.dark) },
      brandColor: color && HEX.test(color) ? color : null,
    };
  }, [a]);
}
