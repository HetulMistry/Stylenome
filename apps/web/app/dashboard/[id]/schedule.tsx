import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { LibraryDetail, ScanChanges } from "@stylenome/api-client";
import { api } from "../../../lib/api";
import { explain } from "../../account";
import { Select } from "../../ui/select";
import { date, plural } from "../shared";

const choices = [
  { value: "never", label: "Only when I rescan" },
  { value: "day", label: "Every day" },
  { value: "week", label: "Every week" },
] as const;
type Choice = (typeof choices)[number]["value"];

function describe({ tokens, screenshots, compared }: ScanChanges) {
  const pictures = compared
    ? `${screenshots} of ${plural(compared, "screenshot")} changed`
    : "screenshots could not be compared";
  return `The last rescan found ${plural(tokens, "drifted token")}, and ${pictures}`;
}

export function Schedule({ item }: { item: LibraryDetail }) {
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: (choice: Choice) =>
      api.scheduleItem(item.id, choice === "never" ? null : choice),
    onSettled: () => client.invalidateQueries({ queryKey: ["library"] }),
  });
  // The choice shows at once, and the saved one returns if saving fails.
  const chosen =
    save.isPending && save.variables
      ? save.variables
      : (item.schedule?.every ?? "never");
  return (
    <section className="block comparison" aria-labelledby="schedule">
      <h2 id="schedule">Repeat this scan</h2>
      <p>
        Repeated scans run while Stylenome is running. They keep the design
        brief and never start an AI model.
      </p>
      <div className="comparison-choice">
        <label htmlFor="schedule-every">Scan again</label>
        <Select<Choice>
          id="schedule-every"
          value={chosen}
          options={[...choices]}
          onChange={(choice) => save.mutate(choice)}
        />
      </div>
      {save.error && <p role="alert">{explain(save.error)}</p>}
      <p role="status">
        {item.schedule &&
          `Next scan after ${date.format(new Date(item.schedule.nextAt))}`}
      </p>
      {item.changes && <p>{describe(item.changes)}</p>}
    </section>
  );
}
