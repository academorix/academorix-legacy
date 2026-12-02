"use client";

/**
 * The category page's islands (ACA-2604; board AppsStoreCategory, apps/academorix/docs/src/internal/standards/ui.md "Category
 * page"):
 *
 *   `CategoriesMenu`   the header's "Categories": a menu of the seven category pages, the current
 *                      one marked with a check (never colour alone);
 *   `CategoryCrumbs`   the breadcrumb, Apps › the category (HeroUI `Breadcrumbs`);
 *   `CategoryBrowse`   the filter row and the grid: "Works with" as one single-choice chip row
 *                      (HeroUI `TagGroup`), "Price" as a segmented control read for the chosen plan,
 *                      "Sorted" as the shared picker (A to Z, free first), then the cards. Below the
 *                      wide layout, where the header leaves the plan out, the row's trailing group
 *                      opens with the page's "Prices for" picker (`planPicker`), as the home's add-ons
 *                      head does.
 *
 * The server draws every card and hands in plain facts per app (`CategoryItem`: its partners, whether
 * it runs on our account, its price kind on each plan), so the first paint is the whole list in A to Z
 * order and a filter only hides cards: nothing moves without script, nothing is fetched, and the
 * choice goes nowhere (no address, no analytics). A screen reader hears how many apps show after a
 * change; no match shows the empty line with "Show every app".
 */
import { Check, ChevronDown } from "@gravity-ui/icons";
import { Segment } from "@heroui-pro/react/segment";
import { Breadcrumbs, Button, Dropdown, Label, Tag, TagGroup } from "@heroui/react";
import { useId, useMemo, useState, type Key, type ReactNode } from "react";

import {
  CATEGORY_SORTS,
  NO_FILTER,
  PRICE_FILTERS,
  matchesFilter,
  sortItems,
  type CategoryFilter,
  type CategoryItem,
  type CategorySort,
} from "@/src/functions/apps-store/category.function";
import type { AppsStoreCategoryPageWords } from "@/src/constants/marketing/content";
import { fill } from "@/src/constants/marketing/copy.constant";
import {
  ACADEMY_PLAN_IDS,
  type AcademyPlanId,
} from "@/src/functions/marketing/plan-facts.function";

import { Stagger } from "../../kit/motion";
import { PreferencePicker } from "../../util/preferences/picker";
import { useStorePlan } from "./plan";

/** The plan the prices open on, before the page's plan state names one (the board prices on Pro). */
const FIRST_PLAN: AcademyPlanId = "pro";

/* --------------------------------------------------------------------------- the header menu */

export function CategoriesMenu({
  label,
  items,
  current,
  className,
}: {
  /** "Categories": the button's words and the menu's name. */
  label: string;
  items: readonly { key: string; name: string; href: string }[];
  /** The category whose page this is. */
  current: string;
  className?: string;
}) {
  return (
    <span className={className}>
      <Dropdown>
        <Button size="sm" variant="secondary">
          {label}
          <ChevronDown aria-hidden="true" className="size-4" />
        </Button>
        <Dropdown.Popover className="min-w-[240px]" placement="bottom start">
          <Dropdown.Menu aria-label={label}>
            {items.map((item) => (
              <Dropdown.Item key={item.key} href={item.href} id={item.key} textValue={item.name}>
                <Label>{item.name}</Label>
                {item.key === current ? (
                  <Check aria-hidden="true" className="ms-auto size-4 text-accent" />
                ) : null}
              </Dropdown.Item>
            ))}
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>
    </span>
  );
}

/* ------------------------------------------------------------------------------ breadcrumb */

export function CategoryCrumbs({
  label,
  home,
  homeName,
  name,
  parent,
}: {
  /** The breadcrumb's name for a screen reader. */
  label: string;
  /** The store home's address and its name ("Apps"). */
  home: string;
  homeName: string;
  /** The page itself: the category's name, or the app's (ACA-2605). */
  name: string;
  /** Between the store and the page: an app page's category, with its page. */
  parent?: { name: string; href: string };
}) {
  return (
    <nav aria-label={label} className="ld-wrap as-crumbs">
      <Breadcrumbs>
        <Breadcrumbs.Item href={home}>{homeName}</Breadcrumbs.Item>
        {parent ? <Breadcrumbs.Item href={parent.href}>{parent.name}</Breadcrumbs.Item> : null}
        <Breadcrumbs.Item>{name}</Breadcrumbs.Item>
      </Breadcrumbs>
    </nav>
  );
}

/* ------------------------------------------------------------------------ filter and grid */

/** A works-with choice as the chip row shows it: its words (and mark) and its plain name. */
export interface WorksWithChoice {
  key: string;
  label: ReactNode;
  textValue: string;
}

export function CategoryBrowse({
  words,
  choices,
  items,
  cards,
  locale,
  planPicker,
}: {
  words: AppsStoreCategoryPageWords["filter"];
  /** The works-with choices after "All": our own account, then each partner. */
  choices: readonly WorksWithChoice[];
  /** Every listed app's facts, in A to Z order. */
  items: readonly CategoryItem[];
  /** Every listed app's card, drawn on the server. */
  cards: readonly { id: string; node: ReactNode }[];
  locale: string;
  /** The page's "Prices for" picker, shown only below the wide layout (the header has it there). */
  planPicker?: ReactNode;
}) {
  const chosen = useStorePlan();
  const plan = ACADEMY_PLAN_IDS.find((p) => p === chosen) ?? FIRST_PLAN;
  const [filter, setFilter] = useState<CategoryFilter>(NO_FILTER);
  const [sort, setSort] = useState<CategorySort>("az");
  const [changed, setChanged] = useState(false);
  const uid = useId();

  const order = useMemo(() => sortItems(items, sort, plan, locale), [items, sort, plan, locale]);
  const shown = useMemo(
    () => new Set(order.filter((i) => matchesFilter(i, filter, plan)).map((i) => i.id)),
    [order, filter, plan],
  );
  const byId = useMemo(() => new Map(cards.map((c) => [c.id, c.node])), [cards]);
  const keys = useMemo(() => ["all", ...choices.map((c) => c.key)], [choices]);

  const choose = (next: Partial<CategoryFilter>) => {
    setFilter((f) => ({ ...f, ...next }));
    setChanged(true);
  };
  const reset = () => {
    setFilter(NO_FILTER);
    setChanged(true);
  };
  const tick = (key: string) =>
    filter.partner === key ? <Check aria-hidden="true" className="size-4" /> : null;

  return (
    <div className="ld-wrap">
      <div aria-label={words.label} className="as-ct-bar" role="group">
        <span className="as-ct-lab" id={`${uid}-with`}>
          {words.worksWith}
        </span>
        <TagGroup
          aria-labelledby={`${uid}-with`}
          disallowEmptySelection
          selectedKeys={new Set([filter.partner])}
          selectionMode="single"
          size="lg"
          onSelectionChange={(selection) => {
            if (selection === "all") return;
            const next = keys.find((k) => selection.has(k));
            if (next !== undefined) choose({ partner: next });
          }}
        >
          <TagGroup.List className="as-ct-chips">
            <Tag id="all" textValue={words.all}>
              {tick("all")}
              {words.all}
            </Tag>
            {choices.map((c) => (
              <Tag key={c.key} id={c.key} textValue={c.textValue}>
                {tick(c.key)}
                {c.label}
              </Tag>
            ))}
          </TagGroup.List>
        </TagGroup>
        <span aria-hidden="true" className="as-ct-grow" />
        {planPicker}
        <span className="as-ct-lab" id={`${uid}-price`}>
          {words.price}
        </span>
        <Segment
          aria-labelledby={`${uid}-price`}
          selectedKey={filter.price}
          size="sm"
          onSelectionChange={(k: Key) => {
            const next = PRICE_FILTERS.find((p) => p === k);
            if (next) choose({ price: next });
          }}
        >
          <Segment.Item className="w-auto" id="any">
            {words.any}
          </Segment.Item>
          <Segment.Item className="w-auto" id="free">
            {words.free}
          </Segment.Item>
          <Segment.Item className="w-auto" id="paid">
            {words.paid}
          </Segment.Item>
        </Segment>
        <PreferencePicker
          label={words.sort}
          options={CATEGORY_SORTS.map((s) => ({
            id: s,
            label: words.sorts[s],
            textValue: words.sorts[s],
          }))}
          selected={sort}
          triggerText={(option) => (
            <span className="flex items-baseline gap-1">
              <span className="font-normal">{words.sort}</span>
              <span className="font-semibold">{option.label}</span>
            </span>
          )}
          onSelect={(id) => {
            const next = CATEGORY_SORTS.find((s) => s === id);
            if (next) {
              setSort(next);
              setChanged(true);
            }
          }}
        />
      </div>

      <p aria-live="polite" className="sr-only">
        {changed ? fill(words.shown, { count: shown.size }) : ""}
      </p>

      {shown.size === 0 ? (
        <div className="as-ct-empty">
          <p className="as-ct-empty-t">{words.empty.title}</p>
          <p className="as-ct-empty-p">{words.empty.body}</p>
          <Button size="sm" variant="secondary" onPress={reset}>
            {words.empty.reset}
          </Button>
        </div>
      ) : null}

      <Stagger as="ul" className="as-ct-grid">
        {order.map((item) => (
          <li hidden={!shown.has(item.id)} key={item.id}>
            {byId.get(item.id)}
          </li>
        ))}
      </Stagger>
    </div>
  );
}
