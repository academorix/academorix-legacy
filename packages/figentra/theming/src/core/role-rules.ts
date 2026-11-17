/*
 * Role rules: the corner of every HeroUI part by role, the one field structure, and the glass
 * fallbacks, as data plus three small renderers that return CSS text.
 *
 * Nothing imports this file yet. R1-01 (the console revamp) reads it when `css/roles.css` is built.
 * It changes no token, no stylesheet and no theme output.
 *
 * Source and licence: see ../../NOTICE. The idea and the four rule groups (radius roles, selection
 * controls, structure, material fallbacks) follow the older `@stackra/tokens` renderer. The selector
 * lists are the ones measured against the installed HeroUI 3.2.6 stylesheets and written down in
 * docs/plans/radius-and-field-unification.md section 3.2, not a verbatim copy of Stackra's lists.
 */

/** The four corner roles of docs/standards/ui.md ("Radius roles"). */
export type RadiusRole = "mark" | "control" | "surface" | "pill";

/** The CSS value each role reads. Names follow the radius plan, section 2.1. */
export const RADIUS_ROLE_VARIABLE: Readonly<Record<RadiusRole, string>> = {
  mark: "var(--radius-mark)",
  control: "var(--radius)",
  surface: "var(--radius-surface)",
  pill: "var(--radius-pill)",
};

/**
 * HeroUI selectors per role (3.2.6). Selectors that need a side form (first and last child of a
 * button group, the ends of a range) are in `ROLE_SIDE_RULES`, not here.
 */
export const RADIUS_ROLE_SELECTORS: Readonly<Record<RadiusRole, readonly string[]>> = {
  control: [
    ".button",
    ".toggle-button",
    ".tabs__list-container",
    ".tabs__tab",
    ".tabs__indicator",
    ".pagination__link",
    ".calendar__cell",
    ".range-calendar__cell",
    ".calendar__nav-button",
    ".menu-item",
    ".list-box-item",
    ".tag",
    ".tooltip",
    ".kbd",
    ".close-button",
    ".link",
    ".toolbar--attached",
    ".date-input-group__segment",
    ".select__clear-button",
    ".autocomplete__clear-button",
  ],
  surface: [
    ".card",
    ".alert",
    ".modal__dialog",
    ".alert-dialog__dialog",
    ".popover",
    ".dropdown__popover",
    ".select__popover",
    ".combo-box__popover",
    ".autocomplete__popover",
    ".date-picker__popover",
    ".date-range-picker__popover",
    ".color-picker__popover",
    ".toast",
    ".accordion--surface",
    ".table-root--primary",
  ],
  mark: [
    ".checkbox__control",
    ".skeleton",
    ".separator",
    ".progress-bar__track",
    ".progress-bar__fill",
    ".meter__track",
    ".meter__fill",
    ".table__column-resizer",
  ],
  pill: [".chip", ".badge", ".slider__track", ".slider__thumb"],
};

/**
 * Radio and switch take two classes so they also beat HeroUI's size rules
 * (`.switch--sm .switch__thumb`). Both keep their round shape when the base radius is small.
 */
export const SELECTION_CONTROL_SELECTORS: readonly string[] = [
  ".radio .radio__control",
  ".radio .radio__indicator",
  ".switch .switch__control",
  ".switch .switch__thumb",
];

/** Side forms: the outer corners of a joined group take the control radius, the inner ones none. */
export const ROLE_SIDE_RULES: readonly { selector: string; declarations: string }[] = [
  {
    selector:
      ".button-group > .button:not(:last-child), .toggle-button-group > .toggle-button:not(:last-child)",
    declarations: "border-start-end-radius: 0; border-end-end-radius: 0;",
  },
  {
    selector:
      ".button-group > .button:not(:first-child), .toggle-button-group > .toggle-button:not(:first-child)",
    declarations: "border-start-start-radius: 0; border-end-start-radius: 0;",
  },
];

/** Parts that draw the one field look (radius plan, section 2.3). Verified against 3.2.6. */
export const FIELD_PART_SELECTORS: readonly string[] = [
  ".input",
  ".textarea",
  ".input-group",
  ".search-field__group",
  ".number-field__group",
  ".select__trigger",
  ".date-input-group",
];

/** Parts whose block padding is `py-2` in HeroUI 3.2.6 and so can give up the edge width. */
export const FIELD_PADDED_SELECTORS: readonly string[] = [".input", ".textarea"];

/** Avatars keep their own shape (27 percent) and sit outside the scale. */
export const OWN_SHAPE_SELECTORS: readonly string[] = [".avatar"];

/**
 * The attribute a glass surface carries. Nothing in the product paints glass today, so the
 * fallback below is a guard for the day one does: it keys on this attribute and on the two
 * variables a glass surface reads.
 */
export const GLASS_SELECTOR = '[data-material="glass"]';

const list = (selectors: readonly string[]): string => selectors.join(",\n  ");

const rule = (selectors: readonly string[], declarations: string): string =>
  `  ${list(selectors)} {\n    ${declarations}\n  }`;

/** Radius role rules, in `@layer components`, winning over HeroUI's own rules by order. */
export function radiusRoleRules(): string {
  const body = (Object.keys(RADIUS_ROLE_SELECTORS) as RadiusRole[])
    .sort()
    .map((role) =>
      rule(RADIUS_ROLE_SELECTORS[role], `border-radius: ${RADIUS_ROLE_VARIABLE[role]};`),
    );
  const sides = ROLE_SIDE_RULES.map((r) => rule([r.selector], r.declarations));
  const own = rule(OWN_SHAPE_SELECTORS, "border-radius: 27%;");
  return `@layer components {\n${[...body, ...sides, own].join("\n")}\n}\n`;
}

/** Radio and switch stay round whatever the base radius is. */
export function selectionControlRules(): string {
  return `@layer components {\n${rule(SELECTION_CONTROL_SELECTORS, `border-radius: ${RADIUS_ROLE_VARIABLE.pill};`)}\n}\n`;
}

/**
 * A bordered field keeps the height of a button beside it: border-box sizing on the field parts,
 * and block padding reduced by the edge width.
 */
export function structureRules(): string {
  return `@layer components {\n${[
    rule(FIELD_PART_SELECTORS, "box-sizing: border-box;"),
    rule(FIELD_PADDED_SELECTORS, "padding-block: calc(0.5rem - var(--field-border-width, 0px));"),
  ].join("\n")}\n}\n`;
}

/**
 * Glass turns solid under reduced transparency, more contrast, or no backdrop filter.
 * A glass surface reads `--glass-fill` and `--glass-blur`; the fallback sets a solid fill and
 * removes the blur. `--surface` is the solid colour every theme already defines.
 */
export function materialFallbacks(): string {
  const solid = `${GLASS_SELECTOR} {\n      background: var(--surface);\n      -webkit-backdrop-filter: none;\n      backdrop-filter: none;\n    }`;
  const edge = `${GLASS_SELECTOR} {\n      background: var(--surface);\n      border: 1px solid var(--border);\n      -webkit-backdrop-filter: none;\n      backdrop-filter: none;\n    }`;
  return (
    [
      `@media (prefers-reduced-transparency: reduce) {\n  ${solid}\n}`,
      `@media (prefers-contrast: more) {\n  ${edge}\n}`,
      `@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {\n  ${solid}\n}`,
    ].join("\n\n") + "\n"
  );
}

/** All four groups in the order they must appear in a stylesheet. */
export function renderRoleRules(): string {
  return [radiusRoleRules(), selectionControlRules(), structureRules(), materialFallbacks()].join(
    "\n",
  );
}
