import type { ComponentType } from "react";
import { Switch } from "@/components/ui/switch";
import { useUiStore } from "@/lib/store/uiStore";
import { cn } from "@/lib/utils";

export function ToggleRow({
  icon: Icon,
  title,
  description,
  checked,
  onChange,
}: {
  icon: ComponentType<{ className?: string; strokeWidth?: number }>;
  title: string;
  description: string;
  checked: boolean;
  onChange: (c: boolean) => void;
}) {
  const density = useUiStore((state) => state.density);

  return (
    <div
      className={cn(
        "flex items-center justify-between min-h-[44px] rounded-md border border-border bg-background",
        density === "compact" ? "p-2.5" : "p-3",
      )}
    >
      <div className="flex items-center gap-3">
        <Icon className="h-4 w-4 text-muted-foreground" strokeWidth={2.25} />
        <div>
          <p className="text-sm font-medium">{title}</p>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {description}
          </p>
        </div>
      </div>
      <Switch checked={checked} onCheckedChange={onChange} aria-label={title} />
    </div>
  );
}
