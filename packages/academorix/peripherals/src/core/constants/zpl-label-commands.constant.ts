/**
 * Purpose: `ZPL_LABEL_COMMANDS`, the ZPL II commands a label may hold: the label's start and end, fields and field
 *          data, fonts, graphics (`^GF` carries `zplRaster`'s image), the bar codes and the label's layout and copies.
 * Boundary: data, read by `isZplLabel`; an allow-list, so every other command is refused, among them the command and
 *           delimiter prefix changes (`^CC`, `^CD`, `^CT`), every setup and save command (`^J…`, `^K…`, `^M…`), storage
 *           (`^DF`, `^DG`, `^ID`, `^IL`, `^IM`, `^XF`, `^XG`), network (`^N…`), serial and clock (`^S…`) and host
 *           commands. `A` stands for the font command (`^A0N,30,30`, `^A@`), whose second character names the font.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 threat model (a page cannot reconfigure, reset, wipe or reflash a printer through a
 *                     label).
 */

/** The label commands, as their two-letter codes (`A` for the font command). */
export const ZPL_LABEL_COMMANDS = Object.freeze([
  // The label.
  "XA",
  "XZ",
  // Fields and field data.
  "FO",
  "FT",
  "FD",
  "FS",
  "FH",
  "FB",
  "FR",
  "FW",
  "FX",
  "FP",
  "TB",
  // Fonts.
  "A",
  "CF",
  "CI",
  // Graphics.
  "GB",
  "GC",
  "GD",
  "GE",
  "GF",
  "GS",
  // Bar codes and their defaults.
  "B0",
  "B1",
  "B2",
  "B3",
  "B4",
  "B5",
  "B7",
  "B8",
  "B9",
  "BA",
  "BB",
  "BC",
  "BD",
  "BE",
  "BF",
  "BI",
  "BJ",
  "BK",
  "BL",
  "BM",
  "BO",
  "BP",
  "BQ",
  "BR",
  "BS",
  "BT",
  "BU",
  "BX",
  "BY",
  "BZ",
  // The label's layout and copies.
  "LH",
  "LL",
  "LR",
  "LS",
  "LT",
  "PW",
  "PO",
  "PM",
  "PQ",
]);
