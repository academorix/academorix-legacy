/**
 * Small parts the Oversight page's sections share: the section (`OvsSec`), the label over a title
 * (`OvsLabelLine`), the page's icons, a boxed statement and a panel of screens (`OvsPanel`: the
 * board's pale panel with one or two windows cut by its edges, drawn live by the kit's `Shot`).
 * The page follows the visitor's theme (Light / Dark / System, ACA-2328; it was one of the "two
 * dark pages" of the 15 Nov rule): no section forces a tone, except the one inverse stage ("Know",
 * `OvsCards` shape `stage`: Night on a light page, Paper on a dark page, PAGE-TYPES 18). Styles:
 * src/styles/land/oversight.css (`ov-*`).
 */
import { Bell, House, Layers, ListCheck, Lock, Persons, Shield } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { ComponentType, ReactNode, SVGProps } from "react";

import { Status, type StatusKind } from "#components/land/kit/base";
import { Shot } from "#components/land/kit/shot";
import type {
  OvsIconKey,
  OvsLabel,
  OvsStatement,
  ProductShot,
} from "@/src/constants/marketing/content";

import type { SiteContext } from "../types";

const ICONS: Record<OvsIconKey, ComponentType<SVGProps<SVGSVGElement>>> = {
  layers: Layers,
  checklist: ListCheck,
  building: House,
  persons: Persons,
  shield: Shield,
  lock: Lock,
  bell: Bell,
};

/** One of the page's icons. Decorative: the words beside it say what it means. */
export function OvsIcon({ name, className }: { name: OvsIconKey; className?: string }) {
  const I = ICONS[name];
  return <I aria-hidden="true" className={className} />;
}

/** The in-page id of a section: its `anchor`, else its key. */
export const anchorOf = (s: { anchor?: string; _key: string }) => s.anchor ?? s._key;

/** One section of the page, in the visitor's theme. */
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
    <section aria-labelledby={labelledBy} className={cn("ld-band ov-sec", className)} id={id}>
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
 * A panel of screens as the board draws it: the pale panel with one or two windows cut by its
 * edges, captured whole from the board (`frame: "stage"`) and drawn live by the kit's `Shot`. The
 * caller's class sizes the box (`ov-mini` for a card's top, `ov-fill` to cover a column); the
 * panel sits in its top start corner and the box cuts it. The status chip sits in the top end
 * corner.
 */
export function OvsPanel({
  shot,
  site,
  sizes,
  className,
}: {
  shot: ProductShot;
  site: SiteContext;
  sizes: string;
  className?: string;
}) {
  return (
    <div className={cn("ov-panel", className)}>
      <Shot
        caption={false}
        // the panel is cut straight by the box: no rounded corners on the stage wrapper
        className="[&>div>div]:rounded-none"
        shot={shot}
        sizes={sizes}
        words={site.settings.land.status}
      />
    </div>
  );
}
