// ACA-2952: a family invite's fragment form (`/join#token=…`): the token is read in the browser only.
import { joinRoute } from "@/src/components/join/join-route";

const route = joinRoute();
export const generateMetadata = route.generateMetadata;
export default route.Page;
