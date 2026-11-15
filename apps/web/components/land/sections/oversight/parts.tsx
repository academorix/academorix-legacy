/**
 * Small parts the Oversight page's sections share: the dark section with its hairline column
 * guides (`OvsSec`), the label over a title (`OvsLabelLine`), the page's icons, a boxed statement
 * and a part of a screen in its pale tray (`TrayPicture`). The page is one of the two dark pages
 * (owner, 15 Nov): every section carries the dark tokens whatever the visitor's theme. Styles:
 * styles/land/oversight.css (`ov-*`).
 */
import {
  Folder,
  House,
  Layers,
  LayoutCellsLarge,
  ListCheck,
  Lock,
  Magnifier,
  Persons,
  Shield,
} from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import Image from "next/image";
import type { ComponentType, ReactNode, SVGProps } from "react";

import { Status, type StatusKind } from "../../kit/base";
import type { OvsIconKey, OvsLabel, OvsStatement, ProductShot } from "@/lib/marketing/content";

import type { SiteContext } from "../types";

const ICONS: Record<OvsIconKey, ComponentType<SVGProps<SVGSVGElement>>> = {
  grid: LayoutCellsLarge,
  layers: Layers,
  checklist: ListCheck,
  folder: Folder,
  search: Magnifier,
  building: House,
  persons: Persons,
  shield: Shield,
  lock: Lock,
};

/** One of the page's icons. Decorative: the words beside it say what it means. */
export function OvsIcon({ name, className }: { name: OvsIconKey; className?: string }) {
  const I = ICONS[name];
  return <I aria-hidden="true" className={className} />;
}

/** The in-page id of a section: its `anchor`, else its key. */
export const anchorOf = (s: { anchor?: string; _key: string }) => s.anchor ?? s._key;

/** One section of the page: always dark, with the column guides and a hairline above it. */
export function OvsSec({
  id,
  labelledBy,
  className,
  wrapClassName,
  children,
}: {
  id: string;
  /** The id of the section's heading. */
  labelledBy?: string;
  className?: string;
  wrapClassName?: string;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={labelledBy} className={cn("dark ld-band ov-sec", className)} id={id}>
      <div className={cn("ov-in ld-wrap", wrapClassName)}>{children}</div>
    </section>
  );
}

/** The label over a title: a slanted mark, the strong words, then muted words. */
export function OvsLabelLine({ label, className }: { label: OvsLabel; className?: string }) {
  return (
    <p className={cn("ov-label", className)}>
      <b>{label.lead}</b>
      {label.rest ? (
        <>
          <span aria-hidden="true">·</span>
          <span>{label.rest}</span>
        </>
      ) : null}
    </p>
  );
}

/** A boxed statement: small kicker, a display line, a sentence. */
export function OvsStatementBox({ item, className }: { item: OvsStatement; className?: string }) {
  return (
    <div className={cn("ov-pain", className)}>
      <span className="ov-pain-k">{item.kicker}</span>
      <p className="ov-pain-t">{item.title}</p>
      <span className="ld-small text-muted">{item.body}</span>
    </div>
  );
}

/** The status chip of a product status, in the page's words. */
export function StatusChip({
  status,
  site,
}: {
  status: "beta" | "coming" | "sample";
  site: SiteContext;
}) {
  const words = site.settings.land.status;
  const kind: StatusKind = status;
  return <Status kind={kind}>{words[status]}</Status>;
}

/**
 * A part of a screen in its pale tray, as the board crops it: the picture fills the box (whose
 * size the caller's class reserves) from its top start corner, cut by the box's edges. The
 * status chip sits in the box's top end corner.
 */
export function TrayPicture({
  shot,
  site,
  sizes,
  className,
  chip = "end",
}: {
  shot: ProductShot;
  site: SiteContext;
  sizes: string;
  className?: string;
  /** Where the status chip sits: the top end corner (default) or the top start corner. */
  chip?: "end" | "start";
}) {
  const status = shot.status && shot.status !== "shipped" ? shot.status : null;
  return (
    <div className={cn("ov-tray", className)}>
      <Image
        alt={shot.alt}
        className="ov-tray-img"
        height={shot.height}
        sizes={sizes}
        src={shot.src}
        width={shot.width}
      />
      {status ? (
        <span className={cn("ld-corner", chip === "start" && "ov-corner-start")}>
          <StatusChip site={site} status={status} />
        </span>
      ) : null}
    </div>
  );
}
