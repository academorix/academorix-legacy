import { ShareUnavailable } from "@/components/share/share-view";

/** `/s/<token>` for an unknown, expired or revoked link: the expired card, with a 404 status. */
export default function ShareNotFound() {
  return <ShareUnavailable />;
}
