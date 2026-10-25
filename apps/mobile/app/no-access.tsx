import { RouteFallback } from "@/components/ui/route-fallback";

/** A link to another role's area (a coach opening /family/…): say so instead of doing nothing (MOB-033). */
export default function NoAccess() {
  return <RouteFallback kind="noAccess" />;
}
