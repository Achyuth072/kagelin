"use client";

import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

interface TaskCheckboxProps {
  checked: boolean;
  label: string;
  onToggle: (nextChecked: boolean) => void;
  disabled?: boolean;
}

export function TaskCheckbox({
  checked,
  label,
  onToggle,
  disabled = false,
}: TaskCheckboxProps) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      disabled={disabled}
      tabIndex={disabled ? -1 : undefined}
      onClick={(e) => {
        e.stopPropagation();
        if (!disabled) {
          onToggle(!checked);
        }
      }}
      aria-label={`Toggle complete ${label}`}
      className="group/check h-11 w-11 -m-3.5 flex items-center justify-center rounded-full focus-visible:outline-none"
    >
      <span
        className={cn(
          "w-[18px] h-[18px] rounded-[5px] border-2 transition-[color,background-color,border-color,transform] duration-150 flex items-center justify-center group-active/check:scale-95 group-focus-visible/check:ring-2 group-focus-visible/check:ring-brand-text group-focus-visible/check:ring-offset-1 group-focus-visible/check:ring-offset-card",
          checked
            ? "bg-brand border-brand text-brand-foreground"
            : "border-muted-foreground bg-card group-hover/check:border-foreground",
        )}
      >
        {checked && <Check className="h-3.5 w-3.5" strokeWidth={2.25} />}
      </span>
    </button>
  );
}
