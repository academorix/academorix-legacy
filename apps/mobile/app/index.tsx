import { Redirect } from "expo-router";

import { PERSONAS } from "@/lib/persona";
import { useSession } from "@/lib/session";

/** Entry: signed out → sign-in; signed in → the active persona's tab set. */
export default function Index() {
  const { status, persona } = useSession();
  if (status !== "signedIn" || !persona) return <Redirect href="/sign-in" />;
  return <Redirect href={PERSONAS[persona].root} />;
}
