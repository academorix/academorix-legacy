"use client";

import { usePathname } from "fumadocs-core/framework";
import { useTreeContext } from "fumadocs-ui/contexts/tree";
import { useId } from "react";

import { API_VERSIONS } from "@/src/functions/api-versions";
import { productOfPath } from "@/src/functions/help-nav";
import { SHELL } from "@/src/functions/shell-copy";

import { ProductMark } from "./product-mark";
import { useHelpLang } from "./use-help-lang";

/**
 * The sidebar's head (Fumadocs `sidebar.banner`; Help Centre style v2 `.v-side-h`): the open
 * product's mark on its tile, its name and one line, so a reader always knows whose guides the
 * sidebar lists. On Developers pages the API version picker sits under it (proposal principle 8:
 * the version's one home is the developer sidebar's head); it lists the published versions from
 * lib/api-versions.ts and stays disabled while there is only one. The product is the root folder
 * Fumadocs' tree context holds for the page; nothing shows outside one (the home).
 */
export function SidebarBanner() {
  const { root } = useTreeContext();
  const pathname = usePathname();
  const lang = useHelpLang();
  const id = useId();
  const product = productOfPath(pathname);
  if (!product || !("root" in root) || !root.root) return null;
  const words = SHELL[lang];
  const line = words.sideLines[product];
  return (
    <div className="help-side-top">
      <div className="help-side-head">
        <span className="help-pic">
          <ProductMark product={product} />
        </span>
        <span className="help-side-text">
          <span className="help-side-title">{root.name}</span>
          {line ? <span className="help-side-line">{line}</span> : null}
        </span>
      </div>
      {product === "developers" ? (
        <div className="help-version">
          <label className="sr-only" htmlFor={`${id}-version`}>
            {words.developers.version}
          </label>
          <select
            className="help-version-select"
            defaultValue={API_VERSIONS[0]}
            disabled={API_VERSIONS.length < 2}
            id={`${id}-version`}
          >
            {API_VERSIONS.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        </div>
      ) : null}
    </div>
  );
}
