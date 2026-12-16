import { useId } from "react";
import { Clock3 } from "lucide-react";
import { Select as SelectPrimitive } from "radix-ui";
import { DatePicker } from "@/components/ui/date-picker";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import {
  InputGroup,
  InputGroupInput,
  InputGroupAddon,
  InputGroupButton,
} from "@/components/ui/input-group";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
} from "@/components/ui/select";

const quarterHours = Array.from(
  { length: 96 },
  (_, i) =>
    String(Math.floor(i / 4)).padStart(2, "0") +
    ":" +
    String((i % 4) * 15).padStart(2, "0"),
);

export function TimePicker({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (time: string) => void;
  disabled?: boolean;
}) {
  const id = useId();
  const action = label.replace("Ora", "Scegli orario");
  // Presets are shortcuts. Keep arbitrary minutes entered from the keyboard.
  const times =
    value && !quarterHours.includes(value)
      ? [...quarterHours, value].sort()
      : quarterHours;
  return (
    <Field className="min-w-0" data-disabled={disabled}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <InputGroup className="temporal-input">
        <InputGroupInput
          id={id}
          type="time"
          lang="it"
          required
          step={60}
          disabled={disabled}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
        <InputGroupAddon align="inline-end">
          <Select value={value} onValueChange={onChange} disabled={disabled}>
            <SelectPrimitive.Trigger asChild>
              <InputGroupButton
                type="button"
                size="icon-sm"
                aria-label={action}
                title={action}
              >
                <Clock3 data-icon="inline-end" />
              </InputGroupButton>
            </SelectPrimitive.Trigger>
            <SelectContent
              position="popper"
              align="end"
              container={document.body}
              className="max-h-64"
              aria-label={action}
            >
              <SelectGroup>
                {times.map((time) => (
                  <SelectItem key={time} value={time}>
                    {time}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </InputGroupAddon>
      </InputGroup>
    </Field>
  );
}

export function DateTimePicker({
  dateLabel,
  timeLabel,
  allDay,
  date,
  time,
  disabled,
  onDateChange,
  onTimeChange,
}: {
  dateLabel: string;
  timeLabel: string;
  allDay: boolean;
  date: string;
  time: string;
  disabled?: boolean;
  onDateChange: (date: string) => void;
  onTimeChange: (time: string) => void;
}) {
  return (
    <FieldGroup className="flex-row flex-wrap gap-3 *:data-[slot=field]:flex-[1_1_120px] *:data-[slot=field]:first:flex-[2_1_164px]">
      <DatePicker
        label={dateLabel}
        value={date}
        min="1900-01-01"
        max="2199-12-31"
        disabled={disabled}
        onChange={onDateChange}
      />
      {!allDay && (
        <TimePicker
          label={timeLabel}
          value={time}
          disabled={disabled}
          onChange={onTimeChange}
        />
      )}
    </FieldGroup>
  );
}
