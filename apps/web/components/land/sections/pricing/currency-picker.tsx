"use client";

/**
 * The pricing page's display-currency picker (LandPricingCurrencies board). Seven short options,
 * so it is the picker without a search field (docs/standards/ui.md, "Choosing a value"): a React
 * Aria list box with radio semantics, grouped ("Gulf", "Elsewhere"), each row a flag, the code and
 * the name, the chosen one tinted with a check at the end; under the list, why this currency is
 * shown and which currency the academy is billed in.
 *
 * Where it opens ("Where a menu opens"): on pointer screens a popover 4px below the trigger, its
 * end edge lined up with the trigger's (the trigger sits at the end of the page head); at phone
 * width nothing floats, so it is a bottom sheet with the platform's dim, a heading and a close
 * button. Escape, the close button and a press outside close both; focus returns to the trigger.
 *
 * The choice is the site-wide display preference (`./currency`): every price on the page follows.
 */
import { Check, ChevronDown } from "@gravity-ui/icons";
import { Button, Drawer, Header, ListBox, Popover } from "@heroui/react";
import { cn } from "@heroui/styles";
import { useId, useState, useSyncExternalStore, type Key } from "react";

import type { PricingCurrency, PricingCurrencyWords, PricingRegion } from "@/lib/marketing/content";
import { fill } from "@/lib/marketing/copy";

import { isSupportedCurrency, setCurrency, useCurrencyOrigin } from "./currency";
import { CurrencyFlag } from "./flag";
import { usePricing } from "./state";

const PHONE = "(max-width: 767.98px)";

function subscribePhone(fn: () => void) {
  const mq = window.matchMedia(PHONE);
  mq.addEventListener("change", fn);
  return () => mq.removeEventListener("change", fn);
}

/** True at phone width (the server and the first render assume a wider screen). */
function usePhone() {
  return useSyncExternalStore(
    subscribePhone,
    () => window.matchMedia(PHONE).matches,
    () => false,
  );
}

/** One currency row's look in every state: hover is the lighter surface, chosen is the tint and the check. */
const ITEM = cn(
  "flex min-h-10 items-center gap-3 rounded-(--radius) px-3 py-2 text-start text-sm outline-none max-md:min-h-12",
  "transition-[color,background-color,box-shadow] duration-150 ease-out",
  "data-[hovered=true]:bg-default data-[focused=true]:bg-default",
  "data-[pressed=true]:bg-surface-tertiary",
  "data-[selected=true]:bg-accent-soft data-[selected=true]:font-semibold data-[selected=true]:text-accent-soft-foreground",
  "data-[selected=true]:data-[hovered=true]:bg-accent-soft data-[selected=true]:data-[focused=true]:bg-accent-soft",
  "data-[focus-visible=true]:outline-2 data-[focus-visible=true]:-outline-offset-2 data-[focus-visible=true]:outline-focus",
  "data-[disabled=true]:cursor-(--cursor-disabled) data-[disabled=true]:opacity-50",
);

export function PricingCurrencyPicker({
  regions,
  words,
}: {
  regions: readonly PricingRegion[];
  words: PricingCurrencyWords;
}) {
  const { currency } = usePricing(regions);
  const origin = useCurrencyOrigin();
  const phone = usePhone();
  const [open, setOpen] = useState(false);
  const headingId = useId();
  const noteId = useId();

  const named = (c: PricingCurrency) => words.names.find((n) => n.currency === c);
  const offered = new Set(regions.map((r) => r.currency));
  const current = named(currency);
  const triggerText = fill(words.trigger, { code: currency, name: current?.name ?? currency });
  const note = [
    origin === "geo" && current?.country
      ? fill(words.geoNote, { currency: current.plural, country: current.country })
      : null,
    words.billedNote,
  ]
    .filter(Boolean)
    .join(" ");

  const choose = (keys: "all" | Set<Key>) => {
    const key = keys === "all" ? null : [...keys][0];
    if (isSupportedCurrency(key) && key !== currency) setCurrency(key);
    setOpen(false);
  };

  const list = (
    <div className="flex flex-col">
      <ListBox
        aria-describedby={noteId}
        aria-label={words.label}
        className="flex flex-col gap-1 p-1.5 [&>*+*]:mt-0"
        disallowEmptySelection
        selectedKeys={new Set([currency])}
        selectionMode="single"
        onSelectionChange={choose}
      >
        {words.groups.map((g) => (
          <ListBox.Section key={g.label} className="flex flex-col gap-1">
            <Header className="ld-label px-3 pt-2 pb-1 text-muted">{g.label}</Header>
            {g.currencies
              .filter((c) => offered.has(c))
              .map((c) => {
                const n = named(c);
                return (
                  <ListBox.Item
                    key={c}
                    className={ITEM}
                    id={c}
                    textValue={n ? `${c} ${n.long ?? n.name}` : c}
                  >
                    {({ isSelected }) => (
                      <>
                        <CurrencyFlag currency={c} />
                        <span className="w-10 shrink-0 tabular-nums" lang="en">
                          {c}
                        </span>
                        <span
                          className={cn("min-w-0 flex-1", !isSelected && "font-normal text-muted")}
                        >
                          {n?.long ?? n?.name}
                        </span>
                        <span className="grid size-4 shrink-0 place-items-center">
                          {isSelected ? (
                            <Check aria-hidden="true" className="size-4 text-mark" />
                          ) : null}
                        </span>
                      </>
                    )}
                  </ListBox.Item>
                );
              })}
          </ListBox.Section>
        ))}
      </ListBox>
      <p
        className="ld-fine border-t border-separator px-4.5 pt-3 pb-4 text-muted max-md:pb-[max(1rem,env(safe-area-inset-bottom))]"
        id={noteId}
      >
        {note}
      </p>
    </div>
  );

  const trigger = (
    <Button
      aria-label={`${words.label}: ${triggerText}`}
      className={cn(
        "gap-2 font-semibold max-md:h-11",
        // open: the trigger keeps its pressed surface while the list is showing
        open && "bg-surface-secondary",
      )}
      size="sm"
      variant="outline"
    >
      <CurrencyFlag currency={currency} />
      <span className="whitespace-nowrap">{triggerText}</span>
      <ChevronDown
        aria-hidden="true"
        className={cn(
          "size-4 shrink-0 text-muted transition-transform duration-150 motion-reduce:transition-none",
          open && "rotate-180",
        )}
      />
    </Button>
  );

  return (
    <>
      <Popover isOpen={open && !phone} onOpenChange={setOpen}>
        {trigger}
        <Popover.Content
          className="w-[22rem] max-w-[calc(100vw-2rem)] overflow-hidden rounded-(--radius-lg) bg-overlay p-0 text-foreground shadow-(--overlay-shadow)"
          offset={4}
          placement="bottom end"
        >
          <Popover.Dialog aria-label={words.label} className="outline-none">
            {list}
          </Popover.Dialog>
        </Popover.Content>
      </Popover>
      <Drawer.Backdrop isOpen={open && phone} onOpenChange={setOpen}>
        <Drawer.Content placement="bottom">
          <Drawer.Dialog aria-labelledby={headingId} className="flex max-h-[85dvh] flex-col">
            <Drawer.Handle />
            <Drawer.CloseTrigger aria-label={words.close} />
            <Drawer.Header>
              <Drawer.Heading className="ld-h4 font-semibold" id={headingId}>
                {words.label}
              </Drawer.Heading>
            </Drawer.Header>
            <Drawer.Body className="min-h-0 flex-1 overflow-y-auto p-0">{list}</Drawer.Body>
          </Drawer.Dialog>
        </Drawer.Content>
      </Drawer.Backdrop>
    </>
  );
}
