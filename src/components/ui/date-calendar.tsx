import { Calendar } from "@/components/ui/calendar";
import { it } from "react-day-picker/locale";
import { format } from "date-fns";
import { currentRomeDate } from "@/program-calendar";

// These are civil dates. Converting local midnight to UTC can change the day.
const asDay = (iso: string) => new Date(iso + "T12:00:00");

export default function DateCalendar({
  value,
  min,
  max,
  onChange,
}: {
  value: string;
  min?: string;
  max?: string;
  onChange: (day: string) => void;
}) {
  const today = asDay(currentRomeDate());
  const selected = value ? asDay(value) : undefined;
  const start = min ? asDay(min) : undefined;
  const end = max ? asDay(max) : undefined;
  return (
    <Calendar
      className="[--cell-size:2.25rem]"
      mode="single"
      required
      autoFocus
      locale={it}
      weekStartsOn={1}
      today={today}
      selected={selected}
      defaultMonth={selected ?? today}
      startMonth={start}
      endMonth={end}
      disabled={[
        ...(start ? [{ before: start }] : []),
        ...(end ? [{ after: end }] : []),
      ]}
      onSelect={(day) => onChange(format(day, "yyyy-MM-dd"))}
    />
  );
}
