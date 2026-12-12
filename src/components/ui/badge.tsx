import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

function Badge({ className, ...props }: ComponentProps<"span">) {
  return (
    <span
      data-slot="badge"
      className={cn(
        "inline-flex items-center rounded-md bg-secondary px-2 py-1 text-xs text-secondary-foreground",
        className,
      )}
      {...props}
    />
  );
}
export { Badge };
