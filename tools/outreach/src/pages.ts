/**
 * Figentra file contract:
 * Purpose: build the two local HTML pages written to the out folder (outside the repo): the WhatsApp
 *          click-to-chat list and the printable call sheet. The WhatsApp page is a list of wa.me links the
 *          owner opens one by one; it must never become a bulk sender.
 * Scope: tools/outreach
 * Owner: docs-governance
 * Secrets: forbidden. The pages hold personal data and live only in ~/.config/academorix/outreach/out.
 */
import { audience, segmentKey, type Contact } from "./contacts.ts";
import { fillMessage, type WhatsAppFile } from "./copy.ts";

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const CONSENT_ORDER = { existing_relationship: 0, opt_in: 1, none: 2 } as const;
const warmth = (c: Contact) => CONSENT_ORDER[c.consent ?? "none"];

const STYLE = `
:root{--bg:#F9FBF5;--ink:#090B08;--muted:#5b6157;--line:#d9ddd2;--card:#fff}
@media (prefers-color-scheme:dark){:root{--bg:#090B08;--ink:#F9FBF5;--muted:#a3a99d;--line:#2a2e27;--card:#12150f}}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 system-ui,-apple-system,Segoe UI,Tajawal,sans-serif}
main{max-width:1100px;margin:0 auto;padding:16px}
table{width:100%;border-collapse:collapse}th,td{padding:8px;border-bottom:1px solid var(--line);vertical-align:top;text-align:start}
th{font-size:12px;text-transform:uppercase;color:var(--muted)}
.msg{white-space:pre-wrap;font-size:13px;color:var(--muted);max-width:420px}
a.chat{display:inline-block;padding:6px 12px;border:1.5px solid var(--ink);background:#B5FF56;color:#090B08;text-decoration:none;font-weight:700}
.note{background:var(--card);border:1px solid var(--line);padding:12px;margin:12px 0}
label{display:block;white-space:nowrap}
`;

/**
 * Who may get a hand-sent WhatsApp: anyone who said yes (consent recorded), and contacts seen in a shared
 * WhatsApp group, once. Directory-only numbers never do.
 */
export const whatsappEligible = (c: Contact) =>
  Boolean(c.phone) && (c.consent !== "none" || c.source === "whatsapp_group");

/** One row per eligible contact: a wa.me link prefilled in the contact's language. */
export function whatsappPage(contacts: Contact[], copy: WhatsAppFile, today: string): string {
  const rows = contacts
    .filter(whatsappEligible)
    .sort(
      (a, b) =>
        warmth(a) - warmth(b) ||
        audience(a).localeCompare(audience(b)) ||
        a.city.localeCompare(b.city),
    );
  const body = rows
    .map((c, i) => {
      const lang = c.language ?? "en";
      const template =
        c.consent === "none" ? copy.openers.group[audience(c)][lang] : copy.openers.warm[lang];
      const text = fillMessage(template, {
        first: c.firstName,
        academy: c.academy || copy.fallback.academy[lang],
        group: c.sourceDetail || copy.fallback.group[lang],
      });
      const digits = (c.phone ?? "").replace("+", ""); // wa.me takes the E.164 number without "+"
      const href = `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
      const id = esc(c.phone ?? "");
      const box = (k: string, label: string) =>
        `<label><input type="checkbox" data-id="${id}" data-k="${k}"> ${label}</label>`;
      return `<tr><td>${i + 1}</td><td><strong>${esc(c.name || "(no name)")}</strong><br>${esc(c.academy)}<br><small>${esc([c.city, c.country].filter(Boolean).join(", "))}</small></td>
<td><small>${esc(segmentKey(c))}${c.sourceDetail ? `<br>${esc(c.sourceDetail)}` : ""}</small></td><td class="msg" dir="auto">${esc(text)}</td>
<td><a class="chat" href="${esc(href)}" target="_blank" rel="noopener">Open chat</a></td>
<td>${box("sent", "sent")}${box("replied", "replied")}${box("optout", "opted out")}</td></tr>`;
    })
    .join("\n");
  const followUps = (["yes", "no", "later"] as const)
    .map((k) =>
      (["en", "ar"] as const)
        .map((l) => {
          const t = fillMessage(copy.followUps[k][l], {
            first: "",
            academy: "",
            link: `${copy.link}&utm_content=${k}-${l}`,
          });
          return `<tr><td>${k}</td><td>${l}</td><td class="msg" dir="auto">${esc(t)}</td><td><button type="button" data-copy="${esc(t)}">Copy</button></td></tr>`;
        })
        .join(""),
    )
    .join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>WhatsApp outreach</title><style>${STYLE}</style></head><body><main>
<h1>WhatsApp outreach, by hand</h1>
<p>Generated ${esc(today)} · ${rows.length} contacts with a phone. Personal data: keep this file on this Mac, delete it after the campaign.</p>
<div class="note"><strong>Rules.</strong> Send from the WhatsApp Business app, one chat at a time, at most 20–30 new chats a day.
Rows ending <code>none</code> are numbers seen in a shared group: they get this one opener only, and no reply or a "no" ends it.
Never add anyone to a broadcast list or a new group. Directory-only numbers are not on this page.
An opt-out goes into <code>~/.config/academorix/outreach/optouts.txt</code> within 24 hours (use "Copy opted-out numbers").
Ticks are stored in this browser only.</div>
<h2>Follow-ups</h2><table><thead><tr><th>Reply</th><th>Lang</th><th>Message</th><th></th></tr></thead><tbody>${followUps}</tbody></table>
<p><button type="button" id="optouts">Copy opted-out numbers</button> <span id="tally"></span></p>
<h2>Contacts</h2>
<table><thead><tr><th>#</th><th>Contact</th><th>Segment</th><th>Opener</th><th></th><th>Status</th></tr></thead><tbody>
${body}
</tbody></table></main>
<script>
const K = "academorix-outreach-wa";
let state = {};
try { state = JSON.parse(localStorage.getItem(K) || "{}"); } catch {}
const save = () => { try { localStorage.setItem(K, JSON.stringify(state)); } catch {} };
const tally = () => {
  const v = Object.values(state);
  document.getElementById("tally").textContent =
    "sent " + v.filter((s) => s.sent).length + " · replied " + v.filter((s) => s.replied).length +
    " · opted out " + v.filter((s) => s.optout).length;
};
for (const box of document.querySelectorAll("input[data-id]")) {
  box.checked = Boolean(state[box.dataset.id]?.[box.dataset.k]);
  box.addEventListener("change", () => {
    state[box.dataset.id] = { ...state[box.dataset.id], [box.dataset.k]: box.checked };
    save(); tally();
  });
}
for (const b of document.querySelectorAll("button[data-copy]")) {
  b.addEventListener("click", () => navigator.clipboard.writeText(b.dataset.copy));
}
document.getElementById("optouts").addEventListener("click", () => {
  const ids = Object.entries(state).filter(([, s]) => s.optout).map(([id]) => id);
  navigator.clipboard.writeText(ids.join("\\n") + (ids.length ? "\\n" : ""));
});
tally();
</script></body></html>
`;
}

/** Printable call sheet: owners first, then by city; contacts with no recorded basis are left out. */
export function callSheet(contacts: Contact[], top: number, today: string): string {
  const rows = contacts
    .filter((c) => c.phone && c.consent && c.consent !== "none")
    .sort(
      (a, b) =>
        Number(audience(b) === "owners") - Number(audience(a) === "owners") ||
        a.city.localeCompare(b.city) ||
        a.name.localeCompare(b.name),
    )
    .slice(0, top);
  const body = rows
    .map(
      (
        c,
        i,
      ) => `<tr><td>${i + 1}</td><td><strong>${esc(c.name)}</strong><br><small>${esc(c.role ?? "role?")}</small></td>
<td>${esc(c.academy)}</td><td>${esc([c.city, c.country].filter(Boolean).join(", "))}</td>
<td><a href="tel:${esc(c.phone ?? "")}">${esc(c.phone ?? "")}</a></td><td>${esc(c.language ?? "en")}</td>
<td>${esc(c.consent ?? "")}</td><td class="msg">${esc(c.notes)}</td><td class="out"></td></tr>`,
    )
    .join("\n");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Call sheet</title><style>${STYLE}
td.out{min-width:180px}
@media print{body{background:#fff;color:#000;font-size:11px}a{color:#000;text-decoration:none}.note{border:1px solid #000}}
</style></head><body><main>
<h1>Call sheet</h1>
<p>Printed ${esc(today)} · top ${rows.length} (owners first, then by city). Script: <code>apps/reels/content/outreach/call-script.md</code>.
Personal data: shred the printout after the campaign.</p>
<div class="note">60 seconds, then ask. Outcome column: <strong>T</strong> trial · <strong>D</strong> demo booked ·
<strong>L</strong> later (date) · <strong>N</strong> not interested · <strong>X</strong> do not contact (add to optouts.txt today).</div>
<table><thead><tr><th>#</th><th>Name</th><th>Academy</th><th>City</th><th>Phone</th><th>Lang</th><th>Basis</th><th>Notes</th><th>Outcome</th></tr></thead><tbody>
${body}
</tbody></table></main></body></html>
`;
}
