/**
 * Documents of the "flows" area in the 2026-11 redesign (part of the local snapshot, the seed of
 * the Sanity dataset). A document here with the same type and slug as an earlier one replaces it.
 *
 * - `/status` (boards LandStatus, LandStatusIncident, canvas v43): the design of the system status
 *   page. System status itself lives on the status host (Better Stack, `STATUS_URL`, still
 *   "Coming" in the footer until it is set up, board LandGoLive L12): monitoring, the live
 *   figures, subscriptions and the RSS feed stay there. This page draws the board's report, which
 *   is sample data, so the page says so in its first line, links to the status host and is kept
 *   out of search. Swap the report for live figures, or point /status at the status host, the day
 *   it opens (see the area's report).
 */
import { STATUS_URL } from "../../../../../functions/marketing/site.function";
import type { AnyDoc, PageDoc } from "../../schema";

const STATUS: PageDoc = {
  _type: "page",
  _id: "page.status",
  slug: "status",
  path: "/status",
  title: "System status",
  seo: {
    title: "System status",
    description:
      "Whether the console, the app, academy websites, payments, notifications and AI are working.",
    noIndex: true,
  },
  sections: [
    {
      _type: "statusBoard",
      _key: "status",
      anchor: "status",
      sample: {
        text: "A preview of our status page with sample figures. Live status opens at status.academorix.com.",
        link: { label: "Live status", href: STATUS_URL },
      },
      overall: {
        state: "ok",
        title: "All systems working",
        detail: "Checked 1 minute ago, 16:40 GST, Saturday 14 Nov 2026",
        chip: "Working",
      },
      history: {
        heading: "Last 90 days",
        legend: { ok: "No problems", warn: "Short slowdown", down: "Outage" },
        from: "90 days ago",
        to: "Today",
        services: [
          {
            name: "Console",
            detail: "console.academorix.com and the desktop app",
            state: "ok",
            chip: "Working",
            uptime: "99.98% uptime",
            label: "Console: 99.98% uptime over the last 90 days, 1 day with a short slowdown",
            slow: [61],
          },
          {
            name: "Coach, family and athlete app",
            detail: "iPhone and Android",
            state: "ok",
            chip: "Working",
            uptime: "99.97% uptime",
            label:
              "Coach, family and athlete app: 99.97% uptime over the last 90 days, 2 days with a short slowdown",
            slow: [61, 73],
          },
          {
            name: "Academy websites",
            detail: "<slug>.academorix.com and own domains",
            state: "ok",
            chip: "Working",
            uptime: "100.00% uptime",
            label: "Academy websites: 100.00% uptime over the last 90 days, no problems",
          },
          {
            name: "Payments and invoices",
            detail: "Card, Apple Pay and Google Pay",
            state: "ok",
            chip: "Working",
            uptime: "99.99% uptime",
            label:
              "Payments and invoices: 99.99% uptime over the last 90 days, 1 day with a short slowdown",
            slow: [40],
          },
          {
            name: "Notifications",
            detail: "Push, email and text messages",
            state: "ok",
            chip: "Working",
            uptime: "99.95% uptime",
            label:
              "Notifications: 99.95% uptime over the last 90 days, 1 day with a short slowdown",
            slow: [86],
          },
          {
            name: "Academorix AI",
            detail: "The Assistant and drafts",
            state: "ok",
            chip: "Working",
            uptime: "99.90% uptime",
            label:
              "Academorix AI: 99.90% uptime over the last 90 days, 2 days with a short slowdown",
            slow: [22, 86],
          },
          {
            name: "academorix.com",
            detail: "This website and Book a demo",
            state: "ok",
            chip: "Working",
            uptime: "100.00% uptime",
            label: "academorix.com: 100.00% uptime over the last 90 days, no problems",
          },
        ],
        note: "Uptime counts every minute a service answered. Planned maintenance is announced at least 7 days before.",
      },
      past: {
        heading: "Past incidents",
        days: [
          {
            label: "11 Nov 2026",
            incidents: [
              {
                title: "Push notifications arrived late",
                state: "ok",
                chip: "Resolved",
                updates: [
                  {
                    time: "18:41",
                    word: "Resolved.",
                    text: "Every queued notification has been delivered. Nothing was lost.",
                  },
                  {
                    time: "18:20",
                    word: "Found.",
                    text: "A delivery queue fell behind after a provider slowdown. We moved traffic to the second route.",
                  },
                  {
                    time: "18:02",
                    word: "Looking into it.",
                    text: "Some families got session reminders up to 15 minutes late.",
                  },
                ],
                affected: "Affected: Notifications, Academorix AI · 39 minutes",
              },
            ],
          },
          {
            label: "3 Nov 2026",
            incidents: [
              {
                title: "Planned maintenance: database upgrade",
                state: "ok",
                chip: "Completed",
                updates: [
                  {
                    time: "03:20",
                    word: "Completed.",
                    text: "Finished 10 minutes early. The console was read-only for 4 minutes.",
                  },
                  {
                    time: "02:00",
                    word: "Started.",
                    text: "Announced to every academy 7 days before, by email and in the console.",
                  },
                ],
                affected: "Affected: Console, Coach, family and athlete app · planned",
              },
            ],
          },
        ],
        earlier: {
          label: "Earlier in November",
          text: "No other incidents.",
          link: { label: "See the incident history", href: STATUS_URL },
        },
      },
      footer: {
        residency:
          "Every academy's personal data is hosted on Amazon Web Services in Milan, Italy (eu-south-1), for now. Some features also process data in other places: AI features in Sweden (Amazon Bedrock) and the United States (Anthropic).",
        times: "Times in Gulf Standard Time (GST) · Run on Better Stack",
      },
    },
  ],
};

export const DOCS: AnyDoc[] = [STATUS];
