import type { Announcements, ScreenReaderInstructions } from "@dnd-kit/core";

export const DND_SCREEN_READER_INSTRUCTIONS: ScreenReaderInstructions = {
  draggable:
    "To pick up a draggable item, press Space or Enter. While dragging, use the arrow keys to move the item. Press Space or Enter again to drop it in its new position, or press Escape to cancel.",
};

interface CreateDndAnnouncementsOptions {
  getLabel: (id: string) => string | null | undefined;
  itemNoun?: string;
}

/**
 * Builds screen-reader announcements for @dnd-kit without exposing raw UUIDs or
 * thrashing aria-live on repeated dragOver events over the same target.
 */
export function createDndAnnouncements({
  getLabel,
  itemNoun = "item",
}: CreateDndAnnouncementsOptions): Announcements {
  let lastOverId: string | null = null;

  const resolveName = (id: string | number): string => {
    const raw = getLabel(String(id));
    if (typeof raw === "string" && raw.trim().length > 0) {
      return raw.trim();
    }
    return `Encrypted ${itemNoun}`;
  };

  return {
    onDragStart({ active }) {
      lastOverId = null;
      return `Picked up ${itemNoun}: ${resolveName(active.id)}.`;
    },
    onDragOver({ active, over }) {
      if (!over) {
        lastOverId = null;
        return undefined;
      }
      const overId = String(over.id);
      if (overId === lastOverId) {
        return undefined;
      }
      lastOverId = overId;
      const targetLabel = getLabel(overId);
      if (typeof targetLabel === "string" && targetLabel.trim().length > 0) {
        return `${resolveName(active.id)} is over ${targetLabel.trim()}.`;
      }
      return `${resolveName(active.id)} moved to a new position.`;
    },
    onDragEnd({ active, over }) {
      lastOverId = null;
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
      lastOverId = null;
      return `Dragging ${resolveName(active.id)} was cancelled.`;
    },
  };
}
