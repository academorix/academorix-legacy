// Sign request ids are minted at runtime: opt back out of the layout's dynamicParams = false.
export const dynamicParams = true;
import { joinRoute } from "@/src/components/join/join-route";

// The app's universal link (`/documents/sign/*`); served here only when the app isn't installed.
const route = joinRoute("sign");
export const generateMetadata = route.generateMetadata;
export default route.Page;
