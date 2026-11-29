"use client";

import { usePathname } from "fumadocs-core/framework";
import { useTreeContext } from "fumadocs-ui/contexts/tree";

import { productOfPath } from "@/lib/help-nav";

import { ProductMark } from "./product-mark";

/**
 * The sidebar's head (Fumadocs `sidebar.banner`; Help canvas v3 `.hp-side-h`): the open product's
 * mark on its tile and its name, so a reader always knows whose guides the sidebar lists. The
 * product is the root folder Fumadocs' tree context holds for the page; nothing shows on a page
 * outside one (the home).
 */
export function SidebarBanner() {
  const { root } = useTreeContext();
  const pathname = usePathname();
  const product = productOfPath(pathname);
  if (!product || !("root" in root) || !root.root) return null;
  return (
    <div className="help-side-head">
      <span className="help-pic">
        <ProductMark product={product} size={22} />
      </span>
      <span className="help-side-title">{root.name}</span>
    </div>
  );
}
