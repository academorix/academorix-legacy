import { Empty } from "@/components/ui/empty";

/** Athlete Goals — targets agreed with a coach. No read model yet (see TASKS.md Requests). */
export default function AthleteGoals() {
  return (
    <Empty
      illustration="team-pennant"
      title="No goals set yet"
      description="The goals you agree with your coach, and how close you are to each, will live here."
    />
  );
}
