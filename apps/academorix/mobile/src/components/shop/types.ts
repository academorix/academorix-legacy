/*
 * The shop's view models (C-shop). The family catalogue read does not exist yet (the server has
 * `adminProducts` and the session-pack catalogue only), so the shop's pieces take these plain
 * shapes as props. When the read lands, a route maps the server answer onto them; no piece
 * reads a hook or holds data of its own. Money is `Money` (integer minor units): amounts are
 * shown through `formatMoney` / `usePriceText` and never animate.
 */
import type { Money } from "@academorix/domain";

import type { Programme } from "@/src/functions/programme.function";

/** A picture as the server returns it: a signed URL (or none yet) and what it shows, in words. */
export interface ShopPicture {
  uri: string | null;
  /** What the picture shows. Never a person's name. */
  label: string;
}

/** One product on a card. */
export interface ShopProductView {
  id: string;
  name: string;
  price: Money;
  picture: ShopPicture | null;
  /** The team or sport the item belongs to; tints the stage while the picture loads. */
  programme?: Programme | undefined;
  soldOut: boolean;
}

/** One collection (a kit, a season, a team's set). */
export interface ShopCollectionView {
  id: string;
  name: string;
  itemCount: number;
  picture: ShopPicture | null;
  programme?: Programme | undefined;
}

export interface ShopSizeView {
  label: string;
  /** False = sold out in this size. */
  available: boolean;
}

/** A product page. */
export interface ShopProductDetail extends ShopProductView {
  description: string;
  pictures: readonly ShopPicture[];
  /** Sizes (or other variants); empty = one size, nothing to choose. */
  sizes: readonly ShopSizeView[];
  /** Days after collection a kit item may be returned; null = not returnable. */
  returnWindowDays: number | null;
}

/** A child the item can be for. */
export interface ShopChild {
  id: string;
  name: string;
}

/** One item inside a kit pack. */
export interface KitPackItemView {
  id: string;
  name: string;
  /** The size the pack gives for this item; null = one size. */
  size: string | null;
  picture: ShopPicture | null;
}

/** A kit pack: the items a team asks for, sold together. */
export interface KitPackView {
  id: string;
  name: string;
  price: Money;
  items: readonly KitPackItemView[];
  programme?: Programme | undefined;
  soldOut: boolean;
}
