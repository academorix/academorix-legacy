/**
 * The slide-to-pay pilot (row 4.34) is shown only when every condition holds; otherwise the
 * pay screen keeps its ordinary button. A swipe can't be done with a screen reader, and the
 * Pro SlideButton's RTL behaviour is unverified, so both fall back to the button. The
 * `earlyAccess` platform flag gates the pilot (off everywhere by default).
 */
export function canSlideToPay(input: {
  flagOn: boolean;
  isRTL: boolean;
  screenReader: boolean;
}): boolean {
  return input.flagOn === true && !input.isRTL && !input.screenReader;
}
