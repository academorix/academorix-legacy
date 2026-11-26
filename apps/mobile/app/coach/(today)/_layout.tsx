import { makeTabStack } from "@/components/tab-stack-layout";

export default makeTabStack({
  screens: [
    { name: "index", home: true },
    { name: "schedule", title: "mobile.tab.week" },
  ],
});
