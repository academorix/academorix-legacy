"use client";

/**
 * In place of the form when a request did not go through (board LandDemoDone, the lower band):
 * the answers are kept and shown, the alert says what happened, and the action says what to do.
 *
 * - `retry` (the email could not be sent, the connection dropped) and `offline`: "Try again".
 * - `wait` (too many requests): the action waits, disabled, until the server's `Retry-After` has
 *   passed, then becomes "Try again".
 * - `mail` (the form is switched off): write to us instead.
 *
 * "Change my answers" goes back to the form with nothing lost.
 */
import { ArrowRotateLeft, Clock, Envelope, TriangleExclamation } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { forwardRef, type ReactNode } from "react";

import type { FormsCopy, LabeledOption } from "@/src/constants/marketing/content";
import type {
  DemoBookingCopy,
  DemoFailureCopy,
} from "@/src/constants/marketing/content/schema/land/demo.constant";
import { fill, fillNodes } from "@/src/constants/marketing/copy.constant";

import { Cta } from "#components/land/kit/cta";
import type { DemoFailure } from "./submit";
import type { Values } from "./values";

type Shown = Exclude<DemoFailure, "invalid">;

const linkCls =
  "rounded-[2px] text-link underline underline-offset-3 hover:text-foreground active:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

export const DemoFailed = forwardRef<
  HTMLElement,
  {
    formId: string;
    failure: Shown;
    /** True while a rate-limited request must still wait. */
    waiting: boolean;
    pending: boolean;
    values: Values;
    sports: readonly LabeledOption[];
    copy: FormsCopy;
    booking: DemoBookingCopy;
    address: string;
    onRetry: () => void;
    onEdit: () => void;
  }
>(function DemoFailed(
  { formId, failure, waiting, pending, values, sports, copy, booking, address, onRetry, onEdit },
  ref,
) {
  const { failed } = booking;
  const words: DemoFailureCopy =
    failure === "offline"
      ? { ...failed.retry, ...failed.offline }
      : failure === "wait"
        ? waiting
          ? failed.wait
          : { ...failed.wait, action: failed.retry.action }
        : failure === "mail"
          ? failed.mail
          : failed.retry;
  const mail = `mailto:${address}`;
  const addressLink = (
    <a className={linkCls} href={mail}>
      {address}
    </a>
  );
  const sportNames = values.sports
    .map((s) => sports.find((o) => o.id === s)?.label ?? s)
    .join(", ");
  const kept: [string, string][] = [
    [copy.common.name, values.name.trim()],
    [copy.common.email, values.email.trim()],
    [failed.keptLabels.academy, values.academy.trim()],
    [failed.keptLabels.sports, sportNames],
  ];

  let action: ReactNode;
  if (failure === "mail") {
    action = (
      <Cta href={mail} size="lg" track="demo.failed.mail" variant="secondary">
        <Envelope aria-hidden="true" className="size-4" />
        {fill(words.action, { address })}
      </Cta>
    );
  } else if (failure === "wait" && waiting) {
    action = (
      <Button className="whitespace-nowrap" isDisabled size="lg" variant="secondary">
        <Clock aria-hidden="true" className="size-4" />
        {words.action}
      </Button>
    );
  } else {
    action = (
      <Button
        className="whitespace-nowrap"
        isPending={pending}
        size="lg"
        variant="secondary"
        onPress={onRetry}
      >
        <ArrowRotateLeft aria-hidden="true" className="size-4 rtl:-scale-x-100" />
        {words.action}
      </Button>
    );
  }

  return (
    <section
      ref={ref}
      aria-labelledby={`${formId}-failed`}
      className="ld-form min-w-0 scroll-mt-[calc(var(--ld-stack-h,72px)+24px)] gap-5! focus:outline-none"
      tabIndex={-1}
    >
      <div className="flex flex-col gap-1">
        <h2 className="ld-h3" id={`${formId}-failed`}>
          {booking.formTitle}
        </h2>
        <p className="ld-small text-muted">{failed.kept}</p>
      </div>
      <dl className="m-0 grid grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-[14px]">
        {kept.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted">{label}</dt>
            <dd className="m-0 truncate font-medium">{value}</dd>
          </div>
        ))}
      </dl>
      <p
        className="flex items-start gap-2 rounded-(--radius-lg) bg-danger-soft px-3 py-2.5 text-[14px] leading-snug text-danger-soft-foreground"
        role="alert"
      >
        <TriangleExclamation aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        <span>
          <b>{words.lead}</b> {fillNodes(words.body, { address })}
        </span>
      </p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {action}
        {words.aside ? <span className="ld-small text-muted">{words.aside}</span> : null}
      </div>
      <p className="ld-fine">{fillNodes(words.fine, { address: addressLink })}</p>
      <div className="border-t border-separator pt-4">
        <Button size="sm" variant="ghost" onPress={onEdit}>
          {failed.edit}
        </Button>
      </div>
    </section>
  );
});
