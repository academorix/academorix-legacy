import { factsRoute } from "@/src/components/land/routes/facts-route";

const route = factsRoute();

export const generateMetadata = route.generateMetadata;
export default route.Page;
