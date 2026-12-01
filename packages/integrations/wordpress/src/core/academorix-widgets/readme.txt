=== Academorix widgets ===
Contributors: academorix
Tags: sports academy, timetable, booking, trial, widgets
Requires at least: 6.3
Tested up to: 6.9
Requires PHP: 7.4
Stable tag: 1.1.0
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

Put your academy's Academorix booking form, timetable and other widgets on any WordPress page as blocks. Beta.

== Description ==

Academorix runs sports academies: programmes, timetables, trials, registration and results. This plugin puts the public parts of your academy's Academorix website on a WordPress page you already run, one block for each widget:

* Trial booking
* Timetable
* Next open day
* Branches map
* Programmes
* Registration start
* Enquiry form
* Fixtures and results

Each widget runs in its own sealed frame, in your academy's colours, and shows only what your Academorix website already shows. It reads nothing about your families. Requests land in Enrolment inside Academorix, never in WordPress.

**Beta.** This is an early release. The plugin's own words are written in fifteen languages (English, Arabic, Hindi, Urdu, Bengali, Malayalam, Filipino, Persian, Russian, Simplified Chinese, French, Spanish, Brazilian Portuguese, German and Turkish). All but English, Arabic and Russian are drafts that a native reader has not yet read.

= What you need =

* An Academorix academy with the website builder switched on.
* A publishable key from Academorix (Website, Widgets, Keys). A publishable key is public by design. It only lets your widgets open on the sites on its allowed list. Nothing secret is ever entered in this plugin.

= How it works =

* A block (or the shortcode) prints one small element for the widget with a link to your Academorix site inside it.
* On a page with a widget, and only there, the plugin adds your academy's own loader script, once, with your publishable key.
* The loader opens the widget in a sealed frame served by your Academorix site. It sets no cookie and stores nothing on the visitor's device.
* The language follows the page's WordPress language. A language your Academorix site does not offer shows your academy's default language.

= Shortcode =

`[academorix widget="timetable"]`

Optional settings: `theme` (auto, light, dark), `lang` (auto or one of the fifteen codes, for example `hi` or `pt-BR`), `look` (card, plain, compact), `mode` (inline, button) and `branch` (one branch's key). The widget names are trial, timetable, open-day, branches, programmes, register, enquiry and results.

== External services ==

This plugin shows widgets that are served by Academorix, a service operated by Academorix (https://academorix.com/). The plugin's PHP code makes no request from your server: it never calls any other site.

What loads, and when:

* **The loader script.** On a page that shows an Academorix widget, the visitor's browser loads one script from your academy's Academorix site, the address you enter in Settings, Academorix (for example `https://yourname.sites.academorix.com/embed/v1/loader.js`). It is added only on pages that contain a widget. The browser sends what it sends with any request: the visitor's IP address, browser details and the address of the page.
* **The widget frame.** The loader then opens the widget in a frame from the same Academorix site. The frame's address carries your publishable key and the options you chose (widget, look, theme, language, branch). Academorix counts a view per site address for your academy's usage page: no cookie, no visitor id, nothing kept on the visitor's device, and counts below 10 are shown as "under 10".
* **The loader's words.** The loader asks the same site once for the words of its buttons in the visitor's language, with no credentials.
* **Connecting and checking (the admin's browser, on Settings, Academorix only).** When an admin presses Connect, their browser (not your server) asks Academorix's public API (`https://api.academorix.com`; for an academy site on Academorix's test domains, the matching test API: `https://api.academorix.online` or `https://staging.api.academorix.com`) to start a request, sending only this site's public address and the word "wordpress", opens the Academorix console in a new tab where an admin of the academy says yes, and asks the API every few seconds for the answer. The answer is the publishable key, the academy's name and the connection's left proof, which the plugin saves. When the settings page opens (at most once an hour) or when Check connection is pressed, the browser asks the API whether this site is still on the key's allowed sites, sending the publishable key and your Academorix site address. When Disconnect is pressed, the browser tells the API that this site left, sending the same two values, this site's address and the connection's left proof (a random value Academorix handed over when the connection was approved; it only proves that this site is the one that connected, so the academy's console can believe it left, and it opens or reads nothing). No cookie or sign-in is sent in any of these requests. Visitors to your site never make them.

All Academorix data is kept in the United Arab Emirates.

Terms of service: https://academorix.com/legal/terms
Privacy policy: https://academorix.com/legal/privacy

== Installation ==

1. In WordPress, go to Plugins, Add Plugin, search for "Academorix widgets", then Install Now and Activate. (Or: Plugins, Add Plugin, Upload Plugin, choose the zip from your Academorix site's downloads page, then Activate.)
2. Go to Settings, Academorix.
3. Press Connect in Academorix. A new tab opens: sign in to Academorix as an admin of your academy and press Allow. Your site's address is added to a new key for you and this page shows Connected. Or paste the site address and the publishable key by hand.
4. Edit a page, add the block "Academorix · Timetable" (or any other widget), and choose its theme and language in the block's sidebar.

In the classic editor, use the Academorix chooser above the editor, or type the shortcode.

== Frequently Asked Questions ==

= Is the key a secret? =

No. A publishable key (it starts with `pk_live_` or `pk_test_`) is safe in page source. It only lets your widgets open on the sites on its allowed list in Academorix. Never paste a secret key into WordPress: this plugin has no field for one.

= The widget shows only a link to my academy's website. =

The loader shows the link when the frame cannot open. The usual cause is that this site's address is not on the key's allowed sites. In Academorix, open Website, Widgets, Keys and add the address your visitors see (for example `https://www.example.com`, with or without `www`, exactly as it appears). Settings, Academorix has a Check connection button.

= Why does the widget not load with my caching or "combine scripts" plugin? =

The loader reads its own script tag. Leave the Academorix loader out of script combining, deferring and delaying options in your performance plugin.

= Does it work with a block theme and with page builders? =

Yes. The block works in the block editor and the site editor. The shortcode works in any builder that runs shortcodes.

= Which language does the widget speak? =

The language of the page, as WordPress knows it, when it is one of the fifteen Academorix languages. Otherwise your academy's default language. You can fix a language per block.

= What does Disconnect do? =

It tells Academorix that this site left (the academy's console then shows it and offers to remove this site from the key) and forgets the key in this plugin. To close the connection completely, remove this site from the key in Academorix (Website, Widgets, Keys).

= What does it store? =

One option with your site address, your publishable key, what the connection recorded (the academy's name, who connected it and when) and the connection's left proof (it only lets this site tell Academorix that it left). Uninstalling the plugin deletes it.

== Changelog ==

= 1.1.0 =
* Disconnect now proves to Academorix that it comes from the site that connected: the connection's left proof, handed over with the approval, is kept with the key and sent with Disconnect, so the academy's console shows "this site left" and offers to remove it from the key. Connections made with 1.0.0 keep working; connect again to give Disconnect its proof.

= 1.0.0 =
* First release (Beta): eight widget blocks, the shortcode, the classic editor chooser, Settings, Academorix with Connect, Check connection and Disconnect, the pinned loader option, and the interface in fifteen languages.

== Upgrade Notice ==

= 1.1.0 =
Disconnect is now believed by your academy's console. Connect again once to give it its proof.

= 1.0.0 =
First release.
