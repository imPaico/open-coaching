import { lazy, Suspense, useId, useState } from "react";
import { CalendarDays } from "lucide-react";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  InputGroup,
  InputGroupInput,
  InputGroupAddon,
  InputGroupButton,
} from "@/components/ui/input-group";
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
} from "@/components/ui/popover";
import { cn } from "cn";

const DateCalendar = lazy(() => import("./date-calendar"));

type DatePickerProps = {
  label: string;
  value: string;
  onChange: (day: string) => void;
  min?: string;
  max?: string;
  inline?: boolean;
  disabled?: boolean;
};

export function DatePicker({
  label,
  value,
  onChange,
  min,
  max,
  inline,
  disabled,
}: DatePickerProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const action =
    "Apri calendario " + label.replace(/^Data /, "").replace(" (inclusa)", "");
  return (
    <Field
      orientation={inline ? "horizontal" : "vertical"}
      data-disabled={disabled}
      className={cn("min-w-0", inline && "shrink-0 justify-between")}
    >
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Popover open={open} onOpenChange={setOpen}>
        <InputGroup className={cn("temporal-input", inline && "w-40 shrink-0")}>
          <InputGroupInput
            id={id}
            type="date"
            lang="it"
            required
            disabled={disabled}
            min={min || "0001-01-01"}
            max={max || "9999-12-31"}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown" && event.altKey) {
                event.preventDefault();
                setOpen(true);
              }
            }}
          />
          <InputGroupAddon align="inline-end">
            <PopoverTrigger asChild>
              <InputGroupButton
                type="button"
                size="icon-sm"
                disabled={disabled}
                aria-label={action}
                title={action}
              >
                <CalendarDays data-icon="inline-end" />
              </InputGroupButton>
            </PopoverTrigger>
          </InputGroupAddon>
        </InputGroup>
        <PopoverContent
          className="w-auto max-h-(--radix-popover-content-available-height) overflow-auto p-0"
          collisionPadding={8}
          aria-label={label}
          onOpenAutoFocus={(event) => event.preventDefault()}
        >
          <Suspense
            fallback={
              <p role="status" className="p-3">
                Apertura calendario…
              </p>
            }
          >
            <DateCalendar
              value={value}
              min={min}
              max={max}
              onChange={(day) => {
                onChange(day);
                setOpen(false);
              }}
            />
          </Suspense>
        </PopoverContent>
      </Popover>
    </Field>
  );
}
