import { createBrowserRouter } from "react-router";

import { VENUE_PREFIX } from "@/constants/product.constant";

import { AppRoot, RouteError } from "./root";

/*
 * Venue's routes. The app lives under `/venue` on every console host (ADR 0079), so the router's basename is the
 * prefix and the routes are written relative to it: `/` is `/venue`. Anything else under the prefix is not found.
 * The root route holds the config, session and lock gates, the tenancy and the shell; each screen is its own lazy
 * chunk. three.js arrives only through a `lazy()` import inside the views, never statically.
 *
 *   /venue                   the live page
 *   /venue/wall              the reception screen: no shell (`handle.bare`), no idle lock
 *   /venue/bench             the developer bench
 *   /venue/:venueId/edit     the editor (the console's old address `/academy/facilities/venues/:venueId/edit`
 *                            lands here through its stub)
 */
export const router = createBrowserRouter(
  [
    {
      element: <AppRoot />,
      errorElement: <RouteError />,
      children: [
        {
          index: true,
          lazy: async () => ({ Component: (await import("@/screens/live")).LiveScreen }),
        },
        {
          path: "wall",
          handle: { bare: true },
          lazy: async () => ({ Component: (await import("@/screens/wall")).WallScreen }),
        },
        {
          path: "bench",
          lazy: async () => ({ Component: (await import("@/screens/bench")).BenchScreen }),
        },
        {
          path: ":venueId/edit",
          lazy: async () => ({ Component: (await import("@/screens/editor")).EditorScreen }),
        },
        {
          path: "*",
          lazy: async () => ({ Component: (await import("@/screens/not-found")).NotFoundScreen }),
        },
      ],
    },
  ],
  { basename: VENUE_PREFIX },
);
