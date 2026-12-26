"use client";

import React, { memo, useEffect, useRef } from "react";
import { useTimerStore } from "@/lib/store/timerStore";
import { useTimer } from "@/components/TimerProvider";
import { Play, Pause, X } from "lucide-react";

function formatTime(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins.toString().padStart(2, "0")}:${secs
    .toString()
    .padStart(2, "0")}`;
}

interface PiPTimerProps {
  onClose?: () => void;
}

export const PiPTimer = memo(function PiPTimer({ onClose }: PiPTimerProps) {
  const mode = useTimerStore((s) => s.state.mode);
  const isRunning = useTimerStore((s) => s.state.isRunning);
  const remainingSeconds = useTimerStore((s) => s.state.remainingSeconds);
  const completedSessions = useTimerStore((s) => s.state.completedSessions);
  // Wrapped actions (not the raw store) so play/pause here syncs to the DB —
  // otherwise a resync-on-visibility elsewhere reapplies the stale pre-pause
  // row and the timer appears to auto-start (#70).
  const { start, pause } = useTimer();

  const handlePlayPause = () => {
    if (isRunning) {
      pause();
    } else {
      start();
    }
  };

  const containerRef = useRef<HTMLDivElement>(null);

  // Prevent default context menu inside the PiP window only
  useEffect(() => {
    const ownerDoc = containerRef.current?.ownerDocument;
    if (!ownerDoc) return;
    const handleContextMenu = (e: MouseEvent) => e.preventDefault();
    ownerDoc.addEventListener("contextmenu", handleContextMenu);
    return () => ownerDoc.removeEventListener("contextmenu", handleContextMenu);
  }, []);

  return (
    <div
      ref={containerRef}
      className="flex flex-col items-center justify-center h-full w-full bg-background p-4 select-none"
    >
      {/* Mode Badge */}
      <div className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground mb-2">
        {mode === "focus"
          ? "Focus"
          : mode === "shortBreak"
            ? "Short Break"
            : "Long Break"}
      </div>

      {/* Timer Display */}
      <div className="text-5xl font-light font-mono tracking-tight text-foreground tabular-nums mb-4">
        {formatTime(remainingSeconds)}
      </div>

      {/* Controls */}
      <div className="flex items-center gap-2">
        <button
          onClick={handlePlayPause}
          aria-label={isRunning ? "Pause timer" : "Start timer"}
          className="h-12 w-12 rounded-full bg-primary text-primary-foreground flex items-center justify-center hover:opacity-90 active:scale-95 transition-[color,background-color,border-color,transform,opacity] duration-150"
        >
          {isRunning ? (
            <Pause className="h-5 w-5" strokeWidth={2.25} />
          ) : (
            <Play className="h-5 w-5 ml-0.5" strokeWidth={2.25} />
          )}
        </button>

        {onClose && (
          <button
            onClick={onClose}
            aria-label="Close Picture-in-Picture"
            className="h-10 w-10 rounded-full bg-secondary text-secondary-foreground flex items-center justify-center hover:bg-secondary/80 active:scale-95 transition-[color,background-color,border-color,transform] duration-150"
          >
            <X className="h-4 w-4" strokeWidth={2.25} />
          </button>
        )}
      </div>

      {/* Session Counter */}
      <div className="text-xs text-muted-foreground mt-3">
        {mode === "focus"
          ? `Session ${completedSessions + 1}`
          : mode === "longBreak"
            ? "Cycle Complete"
            : `Break after Session ${completedSessions}`}
      </div>
    </div>
  );
});
