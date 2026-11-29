import "@/src/styles/globals.css";

import { LastResort } from "@/src/components/land/states/last-resort";

/** An address with no valid language segment (`/xx/...`): no shell to draw, so a plain page. */
export default function RootNotFound() {
  return (
    <html lang="en">
      <body className="min-h-screen bg-background text-foreground antialiased">
        <LastResort kind="404" />
      </body>
    </html>
  );
}
