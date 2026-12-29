import { useRef } from "react";
import type { Announcements, ScreenReaderInstructions } from "@dnd-kit/core";
import { UNREADABLE_LABEL } from "@/components/encryption/ReadableText";

export const DND_SCREEN_READER_INSTRUCTIONS: ScreenReaderInstructions = {
  draggable:
    "To pick up a draggable item, press Space or Enter. While dragging, use the arrow keys to move the item. Press Space or Enter again to drop it in its new position, or press Escape to cancel.",
};

interface CreateDndAnnouncementsOptions {
  getLabel: (id: string) => string | null | undefined;
  itemNoun?: string;
  lastOverIdRef?: { current: string | null };
}

/**
 * Builds screen-reader announcements for @dnd-kit without exposing raw UUIDs or
 * thrashing aria-live on repeated dragOver events over the same target.
 */
export function createDndAnnouncements({
  getLabel,
  itemNoun = "item",
  lastOverIdRef,
}: CreateDndAnnouncementsOptions): Announcements {
  const localRef = lastOverIdRef ?? { current: null };

  const resolveName = (id: string | number): string => {
    const raw = getLabel(String(id));
    if (typeof raw === "string" && raw.trim().length > 0) {
      return raw.trim();
    }
    return UNREADABLE_LABEL;
  };

  return {
    onDragStart({ active }) {
      localRef.current = null;
      return `Picked up ${itemNoun}: ${resolveName(active.id)}.`;
    },
    onDragOver({ active, over }) {
      if (!over) {
        localRef.current = null;
        return undefined;
      }
      const overId = String(over.id);
      if (overId === localRef.current) {
        return undefined;
      }
      localRef.current = overId;
      const targetLabel = getLabel(overId);
      if (typeof targetLabel === "string" && targetLabel.trim().length > 0) {
        return `${resolveName(active.id)} is over ${targetLabel.trim()}.`;
      }
      return `${resolveName(active.id)} moved to a new position.`;
    },
    onDragEnd({ active, over }) {
      localRef.current = null;
      if (!over) {
        return `${resolveName(active.id)} was dropped.`;
      }
      const targetLabel = getLabel(String(over.id));
      if (typeof targetLabel === "string" && targetLabel.trim().length > 0) {
        return `Dropped ${resolveName(active.id)} at ${targetLabel.trim()}.`;
      }
      return `Dropped ${resolveName(active.id)}.`;
    },
    onDragCancel({ active }) {
      localRef.current = null;
      return `Dragging ${resolveName(active.id)} was cancelled.`;
    },
  };
}

/**
 * Hook wrapper that preserves `onDragOver` deduplication state across re-renders
 * during an active drag session.
 */
export function useDndAnnouncements({
  getLabel,
  itemNoun = "item",
}: Omit<CreateDndAnnouncementsOptions, "lastOverIdRef">): Announcements {
  const lastOverIdRef = useRef<string | null>(null);

  const resolveName = (id: string | number): string => {
    const raw = getLabel(String(id));
    if (typeof raw === "string" && raw.trim().length > 0) {
      return raw.trim();
    }
    return UNREADABLE_LABEL;
  };

  return {
    onDragStart({ active }) {
      lastOverIdRef.current = null;
      return `Picked up ${itemNoun}: ${resolveName(active.id)}.`;
    },
    onDragOver({ active, over }) {
      if (!over) {
        lastOverIdRef.current = null;
        return undefined;
      }
      const overId = String(over.id);
      if (overId === lastOverIdRef.current) {
        return undefined;
      }
      lastOverIdRef.current = overId;
      const targetLabel = getLabel(overId);
      if (typeof targetLabel === "string" && targetLabel.trim().length > 0) {
        return `${resolveName(active.id)} is over ${targetLabel.trim()}.`;
      }
      return `${resolveName(active.id)} moved to a new position.`;
    },
    onDragEnd({ active, over }) {
      lastOverIdRef.current = null;
      if (!over) {
        return `${resolveName(active.id)} was dropped.`;
      }
      const targetLabel = getLabel(String(over.id));
      if (typeof targetLabel === "string" && targetLabel.trim().length > 0) {
        return `Dropped ${resolveName(active.id)} at ${targetLabel.trim()}.`;
      }
      return `Dropped ${resolveName(active.id)}.`;
    },
    onDragCancel({ active }) {
      lastOverIdRef.current = null;
      return `Dragging ${resolveName(active.id)} was cancelled.`;
    },
  };
}
