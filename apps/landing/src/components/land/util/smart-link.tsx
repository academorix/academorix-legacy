// The one link of the site lives in the kit (src/components/land/kit/link.tsx, PAGE-TYPES section 22):
// an external link opens in a new tab, carries the external mark and tells a screen reader. This
// file keeps the old import path for the callers that still use it.
export { SmartLink } from "../kit/link";
export { isExternal } from "../kit/link-host";
