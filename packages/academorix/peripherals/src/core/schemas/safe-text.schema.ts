/**
 * Purpose: `safeTextSchema`, text a peripheral shows or prints: at most `max` characters, no control character (no
 *          printer or display command) and no full card number.
 * Boundary: a zod schema factory; the shared rule of receipt lines and the customer display's labels and message.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 threat model (no command through text; card data never in our code).
 */
import { z } from "zod";

import { containsCardNumber } from "../functions/contains-card-number.function";
import { hasControlCharacter } from "../functions/has-control-character.function";

/**
 * A schema for safe text of up to `max` characters.
 *
 * @example
 * safeTextSchema(256).parse("Total AED 120.00"); // "Total AED 120.00"
 */
export function safeTextSchema(max: number) {
  return z
    .string()
    .max(max)
    .refine((text) => !hasControlCharacter(text), {
      message: "Text cannot hold control characters",
    })
    .refine((text) => !containsCardNumber(text), { message: "Text cannot hold a card number" });
}
