import { registerFonts, renderPdf } from "@academorix/pdf";

import {
  SignedFormDocument,
  signedFormFonts,
  type SignedFormLang,
  type SignedFormPdfData,
} from "./signed-form-document";

export type { SignedFormLang, SignedFormPdfData };

/** The signed form as PDF bytes in English or Arabic (RTL). Fonts are registered once per process. */
export async function renderSignedFormPdf(
  data: SignedFormPdfData,
  lang: SignedFormLang,
): Promise<Uint8Array> {
  registerFonts(signedFormFonts());
  return renderPdf(<SignedFormDocument data={data} lang={lang} />);
}
