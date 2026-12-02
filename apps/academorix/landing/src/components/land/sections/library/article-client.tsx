"use client";

/**
 * The article page's live parts (board LandArticle): the reading bar under the header, the
 * contents with the section being read marked and the time left, the share buttons (copy the
 * link; the others are plain links) and "Was this useful?". Each keeps its box from the first
 * paint: only a width, a mark and a word change.
 */
import { Check, ChevronDown, Envelope, Link as LinkIcon, LogoLinkedin } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { buttonVariants, cn } from "@heroui/styles";
import { useEffect, useId, useState, type CSSProperties } from "react";

import { fill } from "@/src/constants/marketing/copy.constant";

import { SiteLink } from "../../kit/link";
import { ProviderTile, PROVIDER_MARKS } from "../../kit/provider";
import { spyIndex, spyLine } from "../../util/scroll-spy";

/** How far through `#rs-article` the reader is, 0 to 1. Off (`on` false): no listener, always 0. */
function useReadShare(on = true): number {
  const [share, setShare] = useState(0);
  useEffect(() => {
    const el = on ? document.getElementById("rs-article") : null;
    if (!el) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const r = el.getBoundingClientRect();
      const total = r.height - window.innerHeight * 0.6;
      const read = Math.min(Math.max(-r.top + window.innerHeight * 0.2, 0), Math.max(total, 1));
      setShare(total > 0 ? read / total : 1);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [on]);
  return share;
}

/** The thin bar under the header: how much of the article is read. */
export function ReadingBar({ label }: { label: string }) {
  const share = useReadShare();
  const pct = Math.round(share * 100);
  return (
    <div
      aria-label={label}
      aria-valuemax={100}
      aria-valuemin={0}
      aria-valuenow={pct}
      className="rs-read"
      role="progressbar"
      style={{ ["--rs-read" as string]: share } as CSSProperties}
    >
      <i />
    </div>
  );
}

/**
 * The contents: one link per section, the one being read marked, and the time left. Beside the
 * text it is the sticky list; on a phone (board LandResourceStates 1 and 2) it folds into one
 * line, "On this page" with the section being read ("2 of 6 · Count spaces before sessions"),
 * a thin bar of how far the reader is, and opens to the numbered list with the time left.
 */
export function Contents({
  items,
  title,
  now,
  progress,
  minutes,
}: {
  items: { id: string; label: string }[];
  title: string;
  /** `{n}`, `{total}` and `{title}` of the section being read (the folded line). */
  now: string;
  /** `{percent}` and `{minutes}`. */
  progress: string;
  minutes: number;
}) {
  const share = useReadShare();
  const [current, setCurrent] = useState(items[0]?.id);
  const [open, setOpen] = useState(false);
  const listId = useId();
  // The last heading above the upper third of the window is the one being read. It starts on the
  // first section and moves only with the reader's own scroll (ACA-2816): the page at the top has
  // read nothing, and the line is capped so a tall window reads like a normal one.
  useEffect(() => {
    const heads = items
      .map((i) => document.getElementById(i.id))
      .filter((h): h is HTMLElement => Boolean(h));
    if (!heads.length) return;
    let frame = 0;
    const read = () => {
      frame = 0;
      const at = spyIndex(
        heads.map((h) => h.getBoundingClientRect().top),
        spyLine(window.innerHeight, 1 / 3),
        window.scrollY,
      );
      setCurrent(heads[at]!.id);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(read);
    };
    read();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [items]);
  // Escape folds the list again and gives focus back to its button.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      document.getElementById(`${listId}-btn`)?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, listId]);
  const pct = Math.round(share * 100);
  const left = Math.max(Math.ceil(minutes * (1 - share)), 0);
  const at = Math.max(
    items.findIndex((i) => i.id === current),
    0,
  );
  const line = progress.replace("{percent}", String(pct)).replace("{minutes}", String(left));
  return (
    <nav
      aria-label={title}
      className="rs-toc"
      data-open={open || undefined}
      style={{ ["--rs-read" as string]: share } as CSSProperties}
    >
      <p className="ld-label rs-toc-t">{title}</p>
      <button
        aria-controls={listId}
        aria-expanded={open}
        className="fs-toc-btn"
        id={`${listId}-btn`}
        type="button"
        onClick={() => setOpen((o) => !o)}
      >
        <span className="fs-toc-txt">
          <span className="fs-toc-k">{title}</span>
          <span className="fs-toc-now">
            {fill(now, { n: at + 1, total: items.length, title: items[at]?.label ?? "" })}
          </span>
        </span>
        <ChevronDown aria-hidden="true" className="fs-toc-chev" />
      </button>
      <span aria-hidden="true" className="fs-toc-bar">
        <i />
      </span>
      <ol className="fs-toc-list" id={listId}>
        {items.map((i, n) => (
          <li key={i.id}>
            {/* states: .rs-toc .fs-toc-list a, states-forms.css */}
            <a
              aria-current={current === i.id ? "true" : undefined}
              href={`#${i.id}`}
              onClick={() => setOpen(false)}
            >
              <i aria-hidden="true" className="fs-toc-n">
                {n + 1}
              </i>
              <span>{i.label}</span>
            </a>
          </li>
        ))}
      </ol>
      <div className="fs-toc-foot">{line}</div>
      <div className="rs-left">
        <span aria-hidden="true" className="rs-bar">
          <i />
        </span>
        <span>{line}</span>
      </div>
    </nav>
  );
}

export interface ShareWords {
  share: string;
  shareLabel: string;
  copyLink: string;
  copied: string;
  whatsapp: string;
  x: string;
  linkedin: string;
  email: string;
}

const btn = String(cn("rs-sbtn", buttonVariants({ variant: "secondary", isIconOnly: true })));

/** Copy the link, WhatsApp, X, LinkedIn and email: as the side rail, or the phone's bottom bar. */
export function Share({
  url,
  title,
  words,
  variant,
}: {
  url: string;
  title: string;
  words: ShareWords;
  variant: "rail" | "bar";
}) {
  const [copied, setCopied] = useState(false);
  // The phone's bar rides the bottom of the window, so at the top of the page it would lie across the
  // cover image: it waits until the reader has begun the article (ACA-2816). The side rail is sticky
  // beside the text and needs no wait.
  const begun = useReadShare(variant === "bar") > 0;
  const u = encodeURIComponent(url);
  const t = encodeURIComponent(title);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2400);
    } catch {
      setCopied(false);
    }
  };
  const links = [
    {
      key: "wa",
      label: words.whatsapp,
      href: `https://wa.me/?text=${t}%20${u}`,
      icon: <ProviderTile entry={{ name: "WhatsApp", mark: PROVIDER_MARKS.whatsapp }} size="xs" />,
    },
    {
      key: "x",
      label: words.x,
      href: `https://x.com/intent/post?text=${t}&url=${u}`,
      icon: (
        <span aria-hidden="true" className="rs-x">
          X
        </span>
      ),
    },
    {
      key: "in",
      label: words.linkedin,
      href: `https://www.linkedin.com/sharing/share-offsite/?url=${u}`,
      icon: <LogoLinkedin aria-hidden="true" />,
    },
  ];
  return (
    <div
      aria-label={words.shareLabel}
      className={variant === "rail" ? "rs-share" : "rs-sharebar"}
      data-parked={variant === "bar" && !begun ? "" : undefined}
      role="group"
    >
      <span className="rs-sl">{variant === "rail" ? words.share : words.shareLabel}</span>
      <Button
        isIconOnly
        aria-label={copied ? words.copied : words.copyLink}
        className="rs-sbtn"
        data-cta="library.share.copy"
        variant="secondary"
        onPress={copy}
      >
        {copied ? <Check aria-hidden="true" /> : <LinkIcon aria-hidden="true" />}
      </Button>
      <span aria-live="polite" className="sr-only">
        {copied ? words.copied : ""}
      </span>
      {links.map((l) => (
        <SiteLink
          key={l.key}
          aria-label={l.label}
          className={btn}
          data-cta={`library.share.${l.key}`}
          href={l.href}
          mark={false}
        >
          {l.icon}
        </SiteLink>
      ))}
      <a
        aria-label={words.email}
        className={btn}
        data-cta="library.share.email"
        href={`mailto:?subject=${t}&body=${u}`}
      >
        <Envelope aria-hidden="true" />
      </a>
    </div>
  );
}

/** "Was this useful?": two answers, counted anonymously by the site's click analytics. */
export function Useful({
  words,
}: {
  words: { useful: string; usefulBody: string; yes: string; no: string; thanks: string };
}) {
  const [answered, setAnswered] = useState(false);
  return (
    <div className="rs-useful">
      <span className="flex flex-col gap-1">
        <b>{words.useful}</b>
        <span className="ld-small text-muted" role={answered ? "status" : undefined}>
          {answered ? words.thanks : words.usefulBody}
        </span>
      </span>
      {answered ? null : (
        <span className="flex gap-2">
          {(["yes", "no"] as const).map((k) => (
            <Button
              key={k}
              data-cta={`library.useful.${k}`}
              variant="secondary"
              onPress={() => setAnswered(true)}
            >
              {words[k]}
            </Button>
          ))}
        </span>
      )}
    </div>
  );
}
