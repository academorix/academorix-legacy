/**
 * The "moment" strip on top of each add-on card (LandPricingAddOns, landing canvas v52): a small cropped
 * piece of the real interface on a quiet stage, 24 px from the strip's top and sides and cut straight
 * at the card body's edge (PAGE-TYPES 21.1). Drawn with the board's own `am-` classes
 * (`src/styles/land/pricing.css`); every word is a sample text read by key from the document
 * (`moment.words`), never typed here. Decorative for the eye, named for a screen reader by `alt`.
 *
 * A moment that draws a control answers a press (ui.md "Frames"; `live`): the strip is a labelled
 * `kit/example-picture` box, its buttons, field, basket and play disc show the example note and the
 * operations tasks tick and untick (`./addon-moments-client`), back after 20 s untouched. The others
 * draw no control and stay one picture. The strip sits on the card, never inside its link.
 *
 * No inline drawing is written here: icons are @gravity-ui, the crest is the add-on pages' CSS crest, the
 * signature is the e-signatures page's stroke, and the pitch and the shirt are CSS shapes.
 */
import { ArrowRight, Check, Lock, Person, ShoppingBag } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { CSSProperties, ReactNode } from "react";

import { Status } from "#components/land/kit/base";
import { ExamplePicture, PicturePress } from "#components/land/kit/example-picture";
import { LandPerson } from "#components/land/kit/land-person";
import { AoCrest } from "../addons/brand/crest";
import { SignMark } from "../addons/e-signatures/sign-mark";
import { MomentCheck, MomentPlay } from "./addon-moments-client";

type W = (key: string) => string;

const Tick = () => (
  <span className="am-tick">
    <Check aria-hidden="true" />
  </span>
);

const Ok = ({ children }: { children: ReactNode }) => <Status kind="ok">{children}</Status>;

const Disc = () => (
  <span className="am-disc">
    <AoCrest size={16} />
  </span>
);

const dot = (left: string, top: string, dx: string, dy: string): CSSProperties =>
  ({ left, top, "--dx": dx, "--dy": dy }) as CSSProperties;

/**
 * One moment per add-on id; `end` marks a strip whose piece hangs from the top (a cut card), `live` one
 * that draws a control and answers a press.
 */
interface Moment {
  end?: boolean;
  live?: boolean;
  draw: (w: W) => ReactNode;
}

export const MOMENTS: Record<string, Moment> = {
  own_domain: {
    draw: (w) => (
      <span className="am-p" style={{ width: 304, gap: 8 }}>
        <span className="am-r">
          <span className="am-url">
            <Lock aria-hidden="true" />
            <span>{w("url")}</span>
          </span>
        </span>
        <span className="am-r">
          <Ok>{w("chip")}</Ok>
        </span>
        <span className="am-r am-mut">{w("note")}</span>
      </span>
    ),
  },
  white_label: {
    end: true,
    live: true,
    draw: (w) => (
      <span className="am-p cut am-signin" style={{ width: 200, alignItems: "center", gap: 7 }}>
        <AoCrest size={26} />
        <b className="am-b13">{w("academy")}</b>
        <PicturePress className="am-fld">{w("field")}</PicturePress>
        <PicturePress className="am-bt">{w("button")}</PicturePress>
      </span>
    ),
  },
  email_sender: {
    end: true,
    draw: (w) => (
      <span className="am-p cut" style={{ width: 316, gap: 7 }}>
        <span className="am-r">
          <Disc />
          <span className="flex min-w-0 flex-col">
            <b className="am-b13">{w("academy")}</b>
            <span className="am-mut">{w("address")}</span>
          </span>
          <span className="flex-1" />
          <span className="am-mut">{w("time")}</span>
        </span>
        <b className="am-b13">{w("subject")}</b>
        <i className="am-ln" style={{ width: "92%" }} />
        <i className="am-ln" style={{ width: "64%" }} />
      </span>
    ),
  },
  whatsapp_number: {
    draw: (w) => (
      <span className="am-p" style={{ width: 268, gap: 8 }}>
        <span className="am-r">
          <Disc />
          <b className="am-b13">{w("academy")}</b>
          <Tick />
          <span className="am-mut">{w("tag")}</span>
        </span>
        <span className="am-bub">
          {w("message")}
          <span className="am-mut am-tm">{w("time")}</span>
        </span>
      </span>
    ),
  },
  "sms-sender": {
    draw: (w) => (
      <span className="am-p" style={{ width: 272, gap: 8 }}>
        <span className="am-r">
          <b className="am-b13 am-sender">{w("sender")}</b>
          <span className="flex-1" />
          <span className="am-mut">{w("kind")}</span>
        </span>
        <span className="am-bub am-sms">{w("message")}</span>
      </span>
    ),
  },
  branded_app: {
    draw: (w) => (
      <span className="am-home">
        <span className="am-app">
          <span className="am-ico am-glyph am-glyph-cal" />
          <span className="am-al">{w("first")}</span>
        </span>
        <span className="am-app">
          <span className="am-ico am-own">
            <AoCrest size={32} />
          </span>
          <span className="am-al">{w("own")}</span>
        </span>
        <span className="am-app">
          <span className="am-ico am-glyph am-glyph-note" />
          <span className="am-al">{w("third")}</span>
        </span>
      </span>
    ),
  },
  "video-analysis": {
    draw: (w) => (
      <span className="am-clip" style={{ width: 268 }}>
        <span className="am-pitch">
          <i className="am-pitch-mid" />
          <i className="am-pitch-circle" />
          <i className="am-pitch-box start" />
          <i className="am-pitch-box end" />
        </span>
        <span className="am-dt" style={dot("30%", "42%", "16px", "-8px")}>
          <i />
        </span>
        <span className="am-dt" style={dot("52%", "60%", "14px", "6px")}>
          <i />
        </span>
        <span className="am-dt" style={dot("72%", "34%", "-12px", "10px")}>
          <i />
        </span>
        <span className="am-ov ld-chip" style={{ insetInlineStart: 8, top: 8 }}>
          {w("chip")}
        </span>
      </span>
    ),
  },
  payroll: {
    draw: (w) => (
      <span className="am-p" style={{ width: 328, gap: 6 }}>
        <span className="am-r am-ps">
          <b>{w("name1")}</b>
          <span className="am-mut">{w("iban1")}</span>
          <span className="flex-1" />
          <span className="num">{w("pay1")}</span>
        </span>
        <span className="am-r am-ps">
          <b>{w("name2")}</b>
          <span className="am-mut">{w("iban2")}</span>
          <span className="flex-1" />
          <span className="num">{w("pay2")}</span>
        </span>
        <span className="am-r" style={{ paddingTop: 2 }}>
          <Ok>{w("ready")}</Ok>
          <span className="am-mut">{w("count")}</span>
        </span>
      </span>
    ),
  },
  e_signatures: {
    draw: (w) => (
      <span className="am-p" style={{ width: 284, gap: 6 }}>
        <span className="am-mut">{w("doc")}</span>
        <SignMark className="am-sig" />
        <span className="am-line" />
        <span className="am-r">
          <Ok>{w("signed")}</Ok>
          <span className="am-mut">{w("when")}</span>
        </span>
      </span>
    ),
  },
  developer_api: {
    draw: (w) => (
      <span className="am-p am-code" style={{ width: 316, gap: 5 }}>
        <span>
          <b>{w("method")}</b> {w("path")}
        </span>
        <span className="am-mut">{w("auth")}</span>
        <span className="am-ok">{w("ok")}</span>
      </span>
    ),
  },
  live_streaming: {
    live: true,
    draw: (w) => (
      <span className="am-clip am-vid" style={{ width: 236 }}>
        <MomentPlay />
        <Status className="am-ov am-corner" kind="bad">
          {w("live")}
        </Status>
        <span className="am-ov ld-chip" style={{ insetInlineEnd: 8, bottom: 8 }}>
          <Person aria-hidden="true" />
          {w("watching")}
        </span>
      </span>
    ),
  },
  ads_connector: {
    draw: (w) => (
      <span className="am-p" style={{ width: 300, gap: 8 }}>
        <span className="am-r" style={{ gap: 10 }}>
          <span className="ld-chip am-trial">{w("trial")}</span>
          <ArrowRight aria-hidden="true" className="rtl:-scale-x-100" />
          <span className="flex flex-col gap-1.5">
            <span className="ld-chip">{w("one")}</span>
            <span className="ld-chip">{w("two")}</span>
          </span>
        </span>
        <span className="am-r am-mut">
          <Check aria-hidden="true" />
          {w("sent")}
        </span>
      </span>
    ),
  },
  background_checks: {
    draw: (w) => (
      <span className="am-p" style={{ width: 312, gap: 8 }}>
        <span className="am-r">
          {/* The background-check page's first person, the same face (never initials). */}
          <LandPerson
            className="am-av"
            decorative
            demoId="background-check-person-1"
            name={w("name")}
          />
          <span className="flex min-w-0 flex-col">
            <b className="am-b13">{w("name")}</b>
            <span className="am-mut">{w("role")}</span>
          </span>
          <span className="flex-1" />
          <span className="am-mut">{w("ref")}</span>
        </span>
        <span className="am-r">
          <Ok>{w("status")}</Ok>
        </span>
      </span>
    ),
  },
  showcase: {
    live: true,
    draw: (w) => (
      <span
        className="am-p"
        style={{ width: 272, flexDirection: "row", gap: 12, alignItems: "center" }}
      >
        <span className="am-reel">
          <AoCrest size={20} />
          <span className="am-cap">{w("caption")}</span>
        </span>
        <span className="flex min-w-0 flex-col items-start gap-2">
          <b className="am-b13">{w("title")}</b>
          <span className="am-mut">{w("sub")}</span>
          <PicturePress className="am-bt">{w("button")}</PicturePress>
        </span>
      </span>
    ),
  },
  shop: {
    live: true,
    draw: (w) => (
      <span
        className="am-p"
        style={{ width: 236, flexDirection: "row", gap: 12, alignItems: "center" }}
      >
        <span className="am-tee">
          <i className="am-tee-shape" />
        </span>
        <span className="flex min-w-0 flex-col gap-0.5">
          <b className="am-b13">{w("item")}</b>
          <span className="num">{w("price")}</span>
        </span>
        <span className="flex-1" />
        <PicturePress className="ld-chip am-bag" label={w("basket")}>
          <ShoppingBag aria-hidden="true" />
          {w("count")}
        </PicturePress>
      </span>
    ),
  },
  operations: {
    live: true,
    draw: (w) => (
      <span className="am-p" style={{ width: 268, gap: 6 }}>
        <MomentCheck first>{w("t1")}</MomentCheck>
        <MomentCheck first>{w("t2")}</MomentCheck>
        <MomentCheck first={false}>{w("t3")}</MomentCheck>
        <span className="am-r am-mut" style={{ paddingTop: 2 }}>
          {w("duty")}
        </span>
      </span>
    ),
  },
};

/** The strip of one add-on, or nothing when the document gives it no moment. */
export function AddOnMoment({
  id,
  alt,
  words,
}: {
  id: string;
  alt: string;
  words: { key: string; text: string }[];
}) {
  const m = MOMENTS[id];
  if (!m) return null;
  const w: W = (key) => words.find((x) => x.key === key)?.text ?? "";
  if (m.live) {
    return (
      <ExamplePicture className={cn("am-moment", m.end && "end")} label={alt}>
        {m.draw(w)}
      </ExamplePicture>
    );
  }
  return (
    <div aria-label={alt} className={cn("am-moment", m.end && "end")} role="img">
      <span aria-hidden="true" className="contents">
        {m.draw(w)}
      </span>
    </div>
  );
}
