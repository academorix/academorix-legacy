import "@/styles/globals.css";

import type { Metadata, Viewport } from "next";
import { Barlow, Barlow_Condensed, Geist, Geist_Mono } from "next/font/google";

import { Providers } from "./providers";

const barlow = Barlow({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-barlow",
  display: "swap",
});
const barlowCondensed = Barlow_Condensed({
  subsets: ["latin"],
  weight: ["800", "900"],
  style: ["normal", "italic"],
  variable: "--font-barlow-condensed",
  display: "swap",
});
const geist = Geist({ subsets: ["latin"], variable: "--font-geist", display: "swap" });
const geistMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-geist-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "Academorix — the operating system for sports academies",
    template: "%s | Academorix",
  },
  description:
    "Schedules, squads, attendance, progress and payments for every sport — one platform for academy owners, coaches, families and athletes.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fbfcf7" },
    { media: "(prefers-color-scheme: dark)", color: "#0c0e0a" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      suppressHydrationWarning
      className={`${barlow.variable} ${barlowCondensed.variable} ${geist.variable} ${geistMono.variable}`}
      lang="en"
    >
      <body className="min-h-screen bg-background text-foreground antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
