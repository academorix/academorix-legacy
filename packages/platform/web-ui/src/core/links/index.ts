/*
 * Links (ACA-2673 W1, moved from the console for the Website editor app): the arrow link and arrow button for a way
 * on inside the app, the external link and its mark for a way out. The route arrow link that takes HeroUI's link
 * props (`ArrowLinkProps`) is on the `@academorix/web-ui/external-link` entry, so the two arrow links never share
 * a name here.
 */
export { ArrowButton, ArrowLink } from "./arrow-link";
export { ExternalLink, ExternalMark, type ExternalLinkProps } from "./external-link";
