/*
 * The pre-paint script of the app banner (src/components/site/app/banner.tsx), kept in its own file so the
 * Worker smoke can allow it by its exact text and pin that it stays local. It reads one localStorage
 * key and hides the banner that sits just before it when the visitor closed it on this device, or
 * when the page is Safari on an iPhone and the banner is for the academy's own app (Apple's banner
 * shows there). No network, no cookie. The matching constants in banner-enhance.tsx are the same two.
 */
export const APPBAR_KEY = "academorix.appbar.closed";

export const APPBAR_SCRIPT = `(function(){try{var s=document.currentScript,b=s&&s.previousElementSibling;if(!b||!b.hasAttribute("data-st-appbar"))return;var u=navigator.userAgent,c=false;try{c=localStorage.getItem("${APPBAR_KEY}")==="1"}catch(e){}var i=/iPhone|iPod/.test(u)&&/Safari/.test(u)&&!/CriOS|FxiOS|EdgiOS/.test(u);if(c||(i&&b.getAttribute("data-own")==="1"))b.hidden=true}catch(e){}})();`;
