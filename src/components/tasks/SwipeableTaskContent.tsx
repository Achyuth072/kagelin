import React, { useEffect, useRef } from "react";
import {
  animate,
  type PanInfo,
  useMotionValue,
  useMotionValueEvent,
  useTransform,
} from "motion/react";
import * as m from "motion/react-m";
import { Trash2, Check, Sun, Moon, Play } from "lucide-react";
import { cn } from "@/lib/utils";
import { usePrefersReducedMotion } from "@/lib/hooks/usePrefersReducedMotion";
import type { MobileSwipeLeftAction } from "@/lib/store/uiStore";

interface SwipeableTaskContentProps {
  children: React.ReactNode;
  isDesktop: boolean;
  _isDragging: boolean;
  _isHandleActive: boolean;
  onSwipeLeft: () => void;
  onSwipeRight: () => void;
  onSwipeStart?: () => void;
  onSwipeEnd?: () => void;
  className?: string;
  onClick?: (e?: React.MouseEvent) => void;
  suspended?: boolean;
  isCompleted?: boolean;
  triggerHaptic?: (signature?: "tick" | "toggle" | "thud" | "success") => void;
  shouldShowHint?: boolean;
  onHintShown?: () => void;
  swipeLeftAction?: MobileSwipeLeftAction;
}

const SWIPE_THRESHOLD = 75;
const SWIPE_VELOCITY_THRESHOLD = 350;
const SWIPE_MIN_OFFSET_FOR_VELOCITY = 30;

export function SwipeableTaskContent({
  children,
  isDesktop,
  _isDragging,
  _isHandleActive,
  onSwipeLeft,
  onSwipeRight,
  onSwipeStart,
  onSwipeEnd,
  className,
  onClick,
  suspended = false,
  isCompleted = false,
  triggerHaptic,
  shouldShowHint = false,
  onHintShown,
  swipeLeftAction = "delete",
}: SwipeableTaskContentProps) {
  const x = useMotionValue(0);
  const hasHapticFiredRef = useRef(false);

  const completeBgOpacity = useTransform(
    x,
    [0, 15, SWIPE_THRESHOLD],
    [0, 0.4, 1],
    { clamp: true },
  );
  const deleteBgOpacity = useTransform(
    x,
    [-SWIPE_THRESHOLD, -15, 0],
    [1, 0.4, 0],
    { clamp: true },
  );

  const leftIconOpacity = useTransform(x, [0, 15], [0, 1], { clamp: true });
  const rightIconOpacity = useTransform(x, [-15, 0], [1, 0], { clamp: true });

  const leftIconScale = useTransform(
    x,
    [0, SWIPE_THRESHOLD - 15, SWIPE_THRESHOLD],
    [0.85, 1, 1.15],
    { clamp: true },
  );
  const rightIconScale = useTransform(
    x,
    [-SWIPE_THRESHOLD, -SWIPE_THRESHOLD + 15, 0],
    [1.15, 1, 0.85],
    { clamp: true },
  );

  useMotionValueEvent(x, "change", (latestX) => {
    if (isCompleted) return;
    const absX = Math.abs(latestX);
    if (absX >= SWIPE_THRESHOLD && !hasHapticFiredRef.current) {
      hasHapticFiredRef.current = true;
      triggerHaptic?.("tick");
    } else if (absX < SWIPE_THRESHOLD - 20) {
      hasHapticFiredRef.current = false;
    }
  });

  const prefersReducedMotion = usePrefersReducedMotion();

  useEffect(() => {
    if (!shouldShowHint || isDesktop || isCompleted) return;

    if (prefersReducedMotion) {
      onHintShown?.();
      return;
    }

    const timer = setTimeout(() => {
      animate(x, [0, 32, 0, -32, 0], {
        duration: 0.9,
        times: [0, 0.25, 0.5, 0.75, 1],
        ease: "easeInOut",
        onComplete: onHintShown,
      });
    }, 600);

    return () => clearTimeout(timer);
  }, [
    shouldShowHint,
    isDesktop,
    isCompleted,
    prefersReducedMotion,
    x,
    onHintShown,
  ]);

  const handleDragStart = () => {
    hasHapticFiredRef.current = false;
    onSwipeStart?.();
  };

  const handleDragEnd = (
    _: MouseEvent | TouchEvent | PointerEvent,
    info: PanInfo,
  ) => {
    hasHapticFiredRef.current = false;
    onSwipeEnd?.();
    if (isCompleted) return;

    const isLeftTriggered =
      info.offset.x < -SWIPE_THRESHOLD ||
      (info.offset.x < -SWIPE_MIN_OFFSET_FOR_VELOCITY &&
        info.velocity.x < -SWIPE_VELOCITY_THRESHOLD);

    const isRightTriggered =
      info.offset.x > SWIPE_THRESHOLD ||
      (info.offset.x > SWIPE_MIN_OFFSET_FOR_VELOCITY &&
        info.velocity.x > SWIPE_VELOCITY_THRESHOLD);

    if (isLeftTriggered || isRightTriggered) {
      (document.activeElement as HTMLElement)?.blur();
      if (isLeftTriggered) {
        onSwipeLeft();
      } else {
        onSwipeRight();
      }
    }
  };

  if (suspended) {
    return (
      <div className={cn("relative", className)} onClick={onClick}>
        {children}
      </div>
    );
  }

  const leftActionMeta =
    swipeLeftAction === "focus"
      ? {
          bgClass: "bg-brand",
          fgClass: "text-brand-foreground",
          icon: <Play className="h-5 w-5 fill-current" strokeWidth={2.25} />,
          description: "Swipe right to complete, swipe left to start focus",
        }
      : swipeLeftAction === "defer_evening"
        ? {
            bgClass: "bg-[#7B5C9C]",
            fgClass: "text-white",
            icon: <Moon className="h-5 w-5" strokeWidth={2.25} />,
            description:
              "Swipe right to complete, swipe left to defer to evening",
          }
        : swipeLeftAction === "defer_tomorrow"
          ? {
              bgClass: "bg-[#B8934A]",
              fgClass: "text-[#1A1A1A]",
              icon: <Sun className="h-5 w-5" strokeWidth={2.25} />,
              description:
                "Swipe right to complete, swipe left to defer to tomorrow",
            }
          : {
              bgClass: "bg-destructive",
              fgClass: "text-destructive-foreground",
              icon: <Trash2 className="h-5 w-5" strokeWidth={2.25} />,
              description: "Swipe right to complete, swipe left to delete",
            };

  return (
    <div
      className="relative overflow-hidden"
      aria-description={
        !isDesktop && !isCompleted ? leftActionMeta.description : undefined
      }
      data-swipe-left-action={swipeLeftAction}
    >
      <m.div
        className="absolute inset-0 bg-brand flex items-center pl-4"
        style={{ opacity: completeBgOpacity }}
      >
        <m.div
          style={{ opacity: leftIconOpacity, scale: leftIconScale }}
          className="text-brand-foreground pointer-events-none"
        >
          <Check className="h-5 w-5" strokeWidth={2.25} />
        </m.div>
      </m.div>

      <m.div
        className={cn(
          "absolute inset-0 flex items-center justify-end pr-4",
          leftActionMeta.bgClass,
        )}
        style={{ opacity: deleteBgOpacity }}
      >
        <m.div
          style={{ opacity: rightIconOpacity, scale: rightIconScale }}
          className={cn("pointer-events-none", leftActionMeta.fgClass)}
        >
          {leftActionMeta.icon}
        </m.div>
      </m.div>

      <m.div
        key={`content-${isCompleted}`}
        style={{ x }}
        drag={isDesktop ? false : "x"}
        dragDirectionLock
        dragConstraints={{
          left: isCompleted ? 0 : -100,
          right: isCompleted ? 0 : 100,
        }}
        dragElastic={{
          left: isCompleted ? 0 : 0.25,
          right: isCompleted ? 0 : 0.25,
        }}
        dragMomentum={false}
        dragSnapToOrigin={true}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        className={cn(
          "relative z-10 bg-card touch-pan-y select-none",
          className,
        )}
        onClick={onClick}
      >
        {children}
      </m.div>
    </div>
  );
}
