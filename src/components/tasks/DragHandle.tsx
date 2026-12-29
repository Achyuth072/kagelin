import React from "react";
import { GripVertical } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  DraggableAttributes,
  DraggableSyntheticListeners,
} from "@dnd-kit/core";

interface DragHandleProps {
  dragListeners?: DraggableSyntheticListeners;
  dragAttributes?: DraggableAttributes;
  variant?: "desktop" | "mobile";
  ariaLabel?: string;
  onPointerDown?: () => void;
  onPointerUp?: () => void;
  className?: string;
}

export const DragHandle = React.forwardRef<HTMLDivElement, DragHandleProps>(
  (
    {
      dragListeners,
      dragAttributes,
      variant = "desktop",
      ariaLabel = "Drag to reorder",
      onPointerDown,
      onPointerUp,
      className,
    },
    ref,
  ) => {
    const isDesktop = variant === "desktop";

    return (
      <div
        ref={ref}
        data-testid="task-drag-handle"
        aria-label={ariaLabel}
        {...dragListeners}
        {...dragAttributes}
        onPointerDown={(e) => {
          e.stopPropagation();
          onPointerDown?.();
          dragListeners?.onPointerDown?.(e);
        }}
        onPointerUp={() => {
          onPointerUp?.();
        }}
        onPointerCancel={() => {
          onPointerUp?.();
        }}
        className={cn(
          "relative cursor-grab active:cursor-grabbing hover:text-foreground transition-opacity",
          // Increase touch target on mobile using an invisible pseudo-element
          !isDesktop &&
            "after:absolute after:-inset-3 after:content-[''] after:z-10",
          isDesktop
            ? "text-muted-foreground/50 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
            : "text-muted-foreground/70 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm",
          className,
        )}
        style={isDesktop ? undefined : { touchAction: "none" }}
      >
        <GripVertical
          className={cn(isDesktop ? "h-4 w-4" : "h-5 w-5")}
          strokeWidth={2.25}
        />
      </div>
    );
  },
);

DragHandle.displayName = "DragHandle";
