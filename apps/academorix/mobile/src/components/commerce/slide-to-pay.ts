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

/**
 * The hold-to-pay pilot (row 4.34, HeroUI Pro `ProgressButton`) covers the case the slide
 * can't: under RTL the Pro SlideButton is unverified, so the same `earlyAccess` flag shows a
 * press-and-hold button there instead. A hold can't be done with a screen reader, and its
 * fill is an animation, so a screen reader or Reduce Motion keeps the ordinary button.
 */
export function canHoldToPay(input: {
  flagOn: boolean;
  isRTL: boolean;
  screenReader: boolean;
  reduceMotion: boolean;
}): boolean {
  return input.flagOn === true && input.isRTL && !input.screenReader && !input.reduceMotion;
}
