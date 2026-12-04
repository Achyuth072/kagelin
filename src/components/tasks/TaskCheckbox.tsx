"use client";

import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

interface TaskCheckboxProps {
  checked: boolean;
  label: string;
  onToggle: (nextChecked: boolean) => void;
}

export function TaskCheckbox({ checked, label, onToggle }: TaskCheckboxProps) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      onClick={(e) => {
        e.stopPropagation();
        onToggle(!checked);
      }}
      aria-label={`Toggle complete ${label}`}
      className="group/check h-11 w-11 -m-3.5 flex items-center justify-center rounded-full focus-visible:outline-none"
    >
      <span
        className={cn(
          "w-4 h-4 rounded-[4px] border-[1.5px] transition-colors duration-150 flex items-center justify-center group-focus-visible/check:ring-2 group-focus-visible/check:ring-brand-text group-focus-visible/check:ring-offset-1 group-focus-visible/check:ring-offset-card",
          checked
            ? "bg-brand border-brand text-brand-foreground"
            : "border-muted-foreground bg-card",
        )}
      >
        {checked && <Check className="h-3 w-3" strokeWidth={2.25} />}
      </span>
    </button>
  );
}
