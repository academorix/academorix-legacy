import { Status } from "../../badge";
import { Icon } from "../../icon";
import { BasedOn, MockFrame, MockHeading } from "./parts";

const ROWS = [
  { team: "U10 Sharks", pct: 64, delta: "−8 pts" },
  { team: "U14 Falcons", pct: 67, delta: "−5 pts" },
  { team: "Girls U12", pct: 69, delta: "+2 pts" },
];

const FORECASTS = [
  {
    title: "Churn forecast",
    value: "4 families",
    line: "showing early signs of leaving",
    basedOn: "fewer sessions and unanswered RSVPs over 6 weeks.",
  },
  {
    title: "Arrears forecast",
    value: "6 invoices",
    line: "likely to go overdue in October",
    basedOn: "last 3 terms' payment timing per family.",
  },
  {
    title: "Capacity",
    value: "96% full",
    line: "Saturday swim; Wednesday has room",
    basedOn: "bookings vs pool lanes this term.",
  },
];

/** Academy (owner) assistant preview: a plain-language question answered as a table, plus forecasts. */
export function OwnerMockup() {
  return (
    <div
      aria-label="Illustrative academy assistant: asked which teams are under 70% attendance this month, it lists three teams (U10 Sharks 64%, U14 Falcons 67%, Girls U12 69%) and shows the data it used, with churn, arrears and capacity forecasts below."
      role="img"
    >
      <div aria-hidden className="flex flex-col">
        <MockFrame context="Your academy · September" icon="chart" title="Academy assistant">
          <div className="flex justify-end">
            <p className="max-w-[85%] rounded-[6px] rounded-br-none bg-default px-3 py-2 text-sm">
              Which teams are under 70% attendance this month?
            </p>
          </div>

          <div className="flex flex-col gap-3 rounded-(--radius) border border-separator p-3">
            <p className="text-sm">
              <span className="font-semibold">3 teams</span> are under 70% this month.
            </p>
            <table className="w-full text-left text-sm rtl:text-right">
              <thead>
                <tr className="type-label text-muted">
                  <th className="pb-2 font-normal">Team</th>
                  <th className="pb-2 text-right font-normal rtl:text-left">Attendance</th>
                  <th className="hidden pb-2 text-right font-normal sm:table-cell rtl:text-left">
                    vs August
                  </th>
                  <th className="pb-2 font-normal">
                    <span className="sr-only">Status</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-separator">
                {ROWS.map((r) => (
                  <tr key={r.team}>
                    <td className="py-2 pr-2 font-medium">{r.team}</td>
                    <td className="py-2 text-right font-semibold tabular-nums rtl:text-left">
                      {r.pct}%
                    </td>
                    <td className="hidden py-2 text-right text-muted tabular-nums sm:table-cell rtl:text-left">
                      {r.delta}
                    </td>
                    <td className="py-2 pl-2 text-right rtl:text-left">
                      <Status kind="warning">Below 70%</Status>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <BasedOn>1,240 check-ins across 18 teams, 1–27 September.</BasedOn>
          </div>

          <div className="flex flex-col gap-2">
            <MockHeading>Forecasts</MockHeading>
            <ul className="grid gap-2 sm:grid-cols-3">
              {FORECASTS.map((f) => (
                <li
                  key={f.title}
                  className="flex flex-col gap-1 rounded-(--radius) border border-separator p-3"
                >
                  <span className="type-caption text-muted">{f.title}</span>
                  <span className="text-lg font-semibold tabular-nums">{f.value}</span>
                  <span className="text-xs">{f.line}</span>
                  <BasedOn>{f.basedOn}</BasedOn>
                </li>
              ))}
            </ul>
          </div>

          <p className="flex items-center gap-2 rounded-(--radius) bg-default px-3 py-2 text-sm">
            <Icon className="size-4 shrink-0 text-mark" name="file" />
            <span>
              Weekly business report · <span className="tabular-nums">Monday 07:00</span>
            </span>
          </p>
        </MockFrame>
      </div>
    </div>
  );
}
