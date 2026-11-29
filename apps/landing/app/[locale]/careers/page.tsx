import { careersRoute } from "@/components/land/routes/careers-route";

const route = careersRoute();

export const generateMetadata = route.generateMetadata;
export default route.Page;
