import { useCallback, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { printDocument } from "@/lib/desktop/print";

/*
 * Print one document (an invoice, a badge, a pickup slip) instead of the console around it.
 *
 *   const doc = usePrintDocument();
 *   <Button onPress={doc.print}>Print</Button>
 *   {doc.render(<InvoicePage … />)}
 *
 * `render` puts the document in a `.print-doc` node directly under <body>: hidden on screen, the
 * only thing visible to the printer (styles.css, `.amx-printing-doc`). It carries no interactive
 * element and is `aria-hidden`: it is paper, not part of the screen. Works in the browser
 * (`window.print`) and in the desktop app (native print dialog) alike.
 */
export function usePrintDocument() {
  const ref = useRef<HTMLDivElement | null>(null);
  const print = useCallback(() => void printDocument(ref.current), []);
  const render = useCallback(
    (children: ReactNode) =>
      createPortal(
        <div ref={ref} aria-hidden className="print-doc">
          {children}
        </div>,
        document.body,
      ),
    [],
  );
  return { print, render };
}
