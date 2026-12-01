/**
 * Small parts of the About story (ACA-2336): a sample screen's status chip (always an icon and a
 * word, so colour is never the only signal) and its rows. Server components; every word is content.
 */
import { cn } from "@heroui/styles";

import type { AboutRow, AboutStatus, IconKey } from "@/src/constants/marketing/content";

import { Icon } from "#components/land/brand/icon";

const DEFAULT_ICON: Record<AboutStatus["kind"], IconKey> = {
  ok: "check",
  new: "bell",
  warn: "clock",
  neutral: "lock",
};

const TONE: Record<AboutStatus["kind"], string> = {
  ok: "ok",
  new: "new",
  warn: "warn",
  neutral: "co-ab-quiet",
};

/** A status chip of a sample screen (the kit's `.ld-st` tones). */
export function AboutChip({ status, className }: { status: AboutStatus; className?: string }) {
  return (
    <span className={cn("ld-st", TONE[status.kind], className)}>
      <Icon name={status.icon ?? DEFAULT_ICON[status.kind]} />
      {status.label}
    </span>
  );
}

/** One row of a sample screen: title and detail on the start side, the status on the end side. */
export function AboutRowView({ row, index }: { row: AboutRow; index: number }) {
  return (
    <li className="co-ab-row" style={{ ["--i" as string]: index }}>
      <span className="min-w-0">
        <b className="co-ab-row-t">{row.title}</b>
        {row.detail ? <span className="co-ab-row-d">{row.detail}</span> : null}
      </span>
      {row.status ? <AboutChip status={row.status} /> : null}
    </li>
  );
}
