"use client";

/**
 * The pricing page's display-currency picker (LandPricingCurrencies board). Seven short options,
 * so it is the picker without a search field (apps/academorix/help/src/internal/standards/ui.md, "Choosing a value"): a React
 * Aria list box with radio semantics, grouped ("Gulf", "Elsewhere"), each row a flag, the code and
 * the name, the chosen one lit with the library's check at the end; under the list, why this currency is
 * shown and which currency the academy is billed in.
 *
 * Where it opens ("Where a menu opens"): on pointer screens a popover 4px below the trigger, its
 * end edge lined up with the trigger's (the trigger sits at the end of the page head); at phone
 * width nothing floats, so it is a bottom sheet with the platform's dim, a heading and a close
 * button. Escape, the close button and a press outside close both; focus returns to the trigger.
 *
 * The choice is the site-wide display preference (`./currency`): every price on the page follows.
 */
import { ChevronDown } from "@gravity-ui/icons";
import { Button, Drawer, Header, ListBox, Popover } from "@heroui/react";
import { cn } from "@heroui/styles";
import { useId, useState, useSyncExternalStore, type Key } from "react";

import type {
  PricingCurrency,
  PricingCurrencyWords,
  PricingRegion,
} from "@/src/constants/marketing/content";
import { fill } from "@/src/constants/marketing/copy.constant";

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
        disallowEmptySelection
        selectedKeys={new Set([currency])}
        selectionMode="single"
        onSelectionChange={choose}
      >
        {words.groups.map((g) => (
          <ListBox.Section key={g.label}>
            <Header className="ld-label px-3 pt-2 pb-1 text-muted">{g.label}</Header>
            {g.currencies
              .filter((c) => offered.has(c))
              .map((c) => {
                const n = named(c);
                return (
                  <ListBox.Item
                    key={c}
                    className="max-md:min-h-11"
                    id={c}
                    textValue={n ? `${c} ${n.long ?? n.name}` : c}
                    // Pressing the chosen currency is no change, so no selection is reported: it
                    // still confirms and closes (follow-ups 24 and 40).
                    onPress={() => {
                      if (c === currency) setOpen(false);
                    }}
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
                        <ListBox.ItemIndicator />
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
      className="gap-2 font-semibold"
      size="sm"
      variant="secondary"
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
          className="w-[22rem] max-w-[calc(100vw-2rem)] overflow-hidden p-0"
          offset={4}
          placement="bottom end"
        >
          <Popover.Dialog aria-label={words.label} className="outline-none">
            {list}
          </Popover.Dialog>
        </Popover.Content>
      </Popover>
      <Drawer.Backdrop isOpen={open && phone} variant="blur" onOpenChange={setOpen}>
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
