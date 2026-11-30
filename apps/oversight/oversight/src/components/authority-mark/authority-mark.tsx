import type { AuthorityBrand } from "@academorix/oversight-api";
import { clsx } from "clsx";

import { OrgTile } from "@/components/kit/kit";

/*
 * The mark of an authority: its sample crest (a plain geometric mark made for the demo, belonging
 * to nobody) in the file for the page's theme, or the initials tile while the authority has no
 * crest or its brand is not published yet. The crest is the authority's own (`brand.crest`, public
 * paths the server sends, files in `public/crests`); both themes are in the page and the theme class on the page picks one, so a change of theme never reloads it.
 * The name is always written beside the mark (or is the page's own title), so the image is
 * decorative here.
 *
 * `tone="brand-reversed"` is for the band that is the authority's own colour: the crest sits on a
 * tile of the band's reverse so its ground never melts into the band.
 */
export function AuthorityMark({
  authority,
  size = "md",
  tone = "brand",
}: {
  authority: {
    brand: Pick<AuthorityBrand, "markInitials" | "crest"> & { published?: boolean };
  };
  size?: "sm" | "md" | "lg";
  tone?: "default" | "brand" | "brand-reversed";
}) {
  const crestPaths = authority.brand.crest;
  if (!crestPaths || authority.brand.published === false) {
    return <OrgTile initials={authority.brand.markInitials} size={size} tone={tone} />;
  }
  const box = clsx(
    "inline-grid shrink-0 place-items-center",
    size === "sm" && "size-6",
    size === "md" && "size-8",
    size === "lg" && "size-14",
  );
  const image = (theme: "light" | "dark") => (
    <img
      alt=""
      aria-hidden
      className={clsx("size-full", theme === "light" ? "dark:hidden" : "hidden dark:block")}
      draggable={false}
      src={crestPaths[theme]}
    />
  );
  const crest = (
    <>
      {image("light")}
      {image("dark")}
    </>
  );
  if (tone === "brand-reversed") {
    return (
      <span aria-hidden className={clsx(box, "rounded-control bg-accent-foreground p-0.5")}>
        <span className="grid size-full place-items-center">{crest}</span>
      </span>
    );
  }
  return (
    <span aria-hidden className={box}>
      {crest}
    </span>
  );
}
