/*
 * "Find my academy" (spec 057 V.32): the academy's web address as a member types it, reduced to
 * its workspace slug for the bootstrap hint. Tenant hosts are one label under the apex
 * (`kouta.academorix.com`, ADR 0014); the platform's own hosts are never a workspace.
 */
const APEX = ".academorix.com";
const PLATFORM_HOSTS = new Set(["app", "auth", "api", "ops", "go", "www", "console"]);
const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export function workspaceSlugOf(input: string): string | null {
  let value = input.trim().toLowerCase();
  if (!value) return null;
  const query = /[?&]workspace=([^&#]+)/.exec(value);
  if (query) value = query[1] ?? "";
  else {
    value = value.replace(/^[a-z][a-z0-9+.-]*:\/\//, "").replace(/[/?#].*$/, "");
    if (value.endsWith(APEX)) value = value.slice(0, -APEX.length);
    else if (value.includes(".")) return null;
  }
  return SLUG.test(value) && !PLATFORM_HOSTS.has(value) ? value : null;
}
