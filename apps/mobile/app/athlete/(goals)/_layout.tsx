import { FONT } from "@/src/components/tab-stack/tab-stack";
import { makeTabStack } from "@/src/components/tab-stack-layout/tab-stack-layout";

export default makeTabStack({
  screens: [
    { name: "goals", title: "mobile.tab.goals", toolbar: "profile" },
    // A pushed goal: a plain title, not the large brand one.
    {
      name: "goal/[id]",
      options: () => ({
        title: "",
        headerLargeTitle: false,
        headerTitleStyle: { fontFamily: FONT.title },
      }),
    },
  ],
});
