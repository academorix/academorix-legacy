# @academorix/pdf

Brand-agnostic PDF rendering on `@react-pdf/renderer` (fontkit shaping: Arabic joins and mirrors
correctly). Exports `renderPdf`, `registerFonts`, `PdfTable`, `formatMoney` (ISO code, Latin digits,
the currency's minor digits) and `formatDate`, plus the react-pdf primitives a template needs.
Fonts, colours and logos are passed in by the caller; no product literal lives here.

- Font stacks: `fontFamily` may be an array, so one family per Unicode subset (Latin, Arabic) falls
  back per glyph. Weight and style are shared across the stack, so register matching faces.
- fontkit cannot subset WOFF2: embed TTF or plain WOFF.
- First user: the commerce invoice PDF (`services/academorix/money/commerce/pdf`).
