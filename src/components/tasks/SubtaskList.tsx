"use client";

import { useState, useRef, useMemo, useEffect } from "react";
import { createPortal } from "react-dom";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MeasuringStrategy,
  MouseSensor,
  TouchSensor,
  closestCenter,
  defaultDropAnimationSideEffects,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Trash2, Plus } from "lucide-react";
import { useSubtasks } from "@/lib/hooks/useSubtasks";
import { useExternalCalendars } from "@/lib/hooks/useExternalCalendars";
import {
  useCreateTask,
  useCreateTasks,
  useToggleTask,
  useDeleteTask,
  useUpdateTask,
  useReorderTasks,
} from "@/lib/hooks/useTaskMutations";
import { cn } from "@/lib/utils";
import { useHaptic } from "@/lib/hooks/useHaptic";
import { priorityCheckboxClasses } from "./task-utils";
import { useSortableRow, dropLineClasses } from "@/lib/hooks/useSortableRow";
import { useIsAnyModalOpen } from "@/lib/hooks/useIsAnyModalOpen";
import { DragHandle } from "@/components/tasks/DragHandle";
import { computeReorderPairs } from "@/lib/utils/task-dnd";
import { useUiStore } from "@/lib/store/uiStore";
import type { Task } from "@/lib/types/task";
import { notify } from "@/lib/notify";
import {
  parseChecklistPaste,
  formatChecklistPasteToast,
} from "@/lib/utils/checklist-paste";
import {
  ReadableText,
  UNREADABLE_LABEL,
} from "@/components/encryption/ReadableText";

import {
  DND_SCREEN_READER_INSTRUCTIONS,
  useDndAnnouncements,
} from "@/lib/utils/dnd-announcements";

// Extends touch target to 44x44px bounding box.
const touchTargetClasses = {
  default: "after:absolute after:-inset-[15px] after:content-['']",
  delete: "after:absolute after:-inset-1 after:content-['']",
};

interface SubtaskListProps {
  taskId?: string;
  projectId: string | null;
  draftSubtasks?: string[];
  onDraftSubtasksChange?: (subtasks: string[]) => void;
  pendingContent?: string;
  onPendingContentChange?: (content: string) => void;
  onCollapse?: () => void;
  allowReorder?: boolean;
  mode?: "full" | "checklist";
}

interface SubtaskRowProps {
  id: string;
  index: number;
  content: string | null;
  isCompleted: boolean;
  isDraftMode: boolean;
  isEditing: boolean;
  editingContent: string;
  isDesktop: boolean;
  isDndDisabled?: boolean;
  onStartEdit: (id: string, content: string) => void;
  onSaveEdit: (id: string) => void;
  onDelete: (id: string) => void;
  onToggle: (id: string, checked: boolean) => void;
  onEditingContentChange: (val: string) => void;
  onEditKeyDown: (
    e: React.KeyboardEvent<HTMLInputElement>,
    id: string,
    index: number,
  ) => void;
}

function SubtaskItemContent({
  id,
  index,
  content,
  isCompleted,
  isDraftMode,
  isEditing,
  isDesktop,
  editingContent,
  onStartEdit,
  onSaveEdit,
  onDelete,
  onToggle,
  onEditingContentChange,
  onEditKeyDown,
}: SubtaskRowProps) {
  const { trigger } = useHaptic();
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isEditing) {
      const raf = requestAnimationFrame(() => {
        if (inputRef.current) {
          inputRef.current.focus();
          const len = inputRef.current.value.length;
          inputRef.current.setSelectionRange(len, len);
        }
      });
      return () => cancelAnimationFrame(raf);
    }
  }, [isEditing]);

  return (
    <>
      <Checkbox
        checked={isCompleted}
        onCheckedChange={(checked) => onToggle(id, checked as boolean)}
        disabled={isDraftMode}
        aria-label={`Mark "${content ?? UNREADABLE_LABEL}" complete`}
        className={cn(
          "relative h-3.5 w-3.5 !rounded-[3.5px] border shrink-0",
          touchTargetClasses.default,
          priorityCheckboxClasses[4],
        )}
      />
      {isEditing ? (
        <Input
          ref={inputRef}
          value={editingContent}
          onChange={(e) => onEditingContentChange(e.target.value)}
          onFocus={(e) =>
            e.currentTarget.setSelectionRange(
              e.currentTarget.value.length,
              e.currentTarget.value.length,
            )
          }
          onBlur={() => onSaveEdit(id)}
          onKeyDown={(e) => onEditKeyDown(e, id, index)}
          aria-label="Edit step"
          className="flex-1 h-7 py-0 px-0 text-[13px] bg-transparent border-none shadow-none focus-visible:ring-0"
        />
      ) : (
        <div
          role="button"
          tabIndex={0}
          onClick={() => onStartEdit(id, content ?? "")}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onStartEdit(id, content ?? "");
            }
          }}
          className={cn(
            "flex-1 text-[13px] leading-snug transition-colors duration-150 break-words cursor-text focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring rounded-sm",
            isCompleted &&
              "text-muted-foreground line-through decoration-muted-foreground/40",
          )}
        >
          <ReadableText text={content} />
        </div>
      )}
      <Button
        variant="ghost"
        size="icon"
        aria-label="Delete step"
        className={cn(
          "relative h-7 w-7 opacity-100 md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100 transition-opacity text-muted-foreground hover:text-destructive hover:bg-destructive-surface-hover rounded-lg",
          !isDesktop && touchTargetClasses.delete,
        )}
        onClick={() => {
          trigger("tick");
          onDelete(id);
        }}
      >
        <Trash2 className="h-3.5 w-3.5" strokeWidth={2.25} />
      </Button>
    </>
  );
}

function SortableSubtaskItem(props: SubtaskRowProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    isDragging,
    dropLine,
    dndStyle,
  } = useSortableRow(props.id, {
    respectReducedMotion: true,
    disabled: props.isDndDisabled,
  });

  return (
    <div
      ref={setNodeRef}
      style={dndStyle}
      className={cn(
        "group relative flex min-h-9 items-center gap-2.5 py-1 px-2 hover:bg-secondary/10 rounded-md transition-colors",
        isDragging ? "z-20 opacity-30" : "z-10 opacity-100",
        isDragging && "will-change-transform",
        dropLineClasses(dropLine),
      )}
    >
      <DragHandle
        ref={setActivatorNodeRef}
        dragListeners={listeners}
        dragAttributes={attributes}
        variant={props.isDesktop ? "desktop" : "mobile"}
        className="shrink-0"
      />
      <SubtaskItemContent {...props} />
    </div>
  );
}

function StaticSubtaskItem(props: SubtaskRowProps) {
  return (
    <div className="group flex min-h-9 items-center gap-2.5 py-1 px-2 hover:bg-secondary/10 rounded-md transition-colors">
      <SubtaskItemContent {...props} />
    </div>
  );
}

function ChecklistSubtaskItem({
  id,
  content,
  isCompleted,
  isDraftMode,
  onToggle,
}: Pick<
  SubtaskRowProps,
  "id" | "content" | "isCompleted" | "isDraftMode" | "onToggle"
>) {
  return (
    <div
      className="flex min-h-9 items-center gap-2.5 py-1 px-2 hover:bg-secondary/10 rounded-md transition-colors cursor-pointer"
      onClick={(e) => {
        e.stopPropagation();
        if (!isDraftMode) {
          onToggle(id, !isCompleted);
        }
      }}
    >
      <Checkbox
        checked={isCompleted}
        onCheckedChange={(checked) => onToggle(id, checked as boolean)}
        onClick={(e) => e.stopPropagation()}
        disabled={isDraftMode}
        aria-label={`Mark "${content ?? UNREADABLE_LABEL}" complete`}
        className={cn(
          "relative h-3.5 w-3.5 !rounded-[3.5px] border shrink-0",
          touchTargetClasses.default,
          priorityCheckboxClasses[4],
        )}
      />
      <span
        className={cn(
          "flex-1 text-[13px] leading-snug transition-colors duration-150 break-words",
          isCompleted &&
            "text-muted-foreground/60 line-through decoration-muted-foreground/20",
        )}
      >
        <ReadableText text={content} />
      </span>
    </div>
  );
}

export default function SubtaskList({
  taskId,
  projectId,
  draftSubtasks = [],
  onDraftSubtasksChange,
  pendingContent: controlledPendingContent,
  onPendingContentChange: setControlledPendingContent,
  onCollapse,
  allowReorder = false,
  mode = "full",
}: SubtaskListProps) {
  const isDesktop = useUiStore((s) => s.isDesktop);
  const { trigger: triggerHaptic } = useHaptic();
  const { data: externalCalendars = [] } = useExternalCalendars();
  const isBoundCalDavProject = Boolean(
    projectId &&
    externalCalendars.some(
      (c) =>
        c.component_type === "vtodo" &&
        c.linked_project_id === projectId &&
        c.sync_enabled,
    ),
  );

  const [internalNewSubtaskContent, setInternalNewSubtaskContent] =
    useState("");
  const newStepInputRef = useRef<HTMLInputElement>(null);

  const isControlled = controlledPendingContent !== undefined;
  const newSubtaskContent = isControlled
    ? controlledPendingContent
    : internalNewSubtaskContent;
  const setNewSubtaskContent = (val: string) => {
    if (isControlled) {
      setControlledPendingContent?.(val);
    } else {
      setInternalNewSubtaskContent(val);
    }
  };

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingContent, setEditingContent] = useState("");

  const { data: subtasks } = useSubtasks(taskId || null);
  const createMutation = useCreateTask();
  const createManyMutation = useCreateTasks();
  const toggleMutation = useToggleTask();
  const updateMutation = useUpdateTask();
  const deleteMutation = useDeleteTask();
  const reorderMutation = useReorderTasks();

  const isDraftMode = !taskId;
  const items = useMemo(
    () => (isDraftMode ? draftSubtasks : subtasks || []),
    [isDraftMode, draftSubtasks, subtasks],
  );

  const [activeId, setActiveId] = useState<string | null>(null);
  const [lockLocal, setLockLocal] = useState(false);
  const [localItems, setLocalItems] = useState<(string | Task)[]>([]);

  const displayItems = useMemo(
    () => (activeId || lockLocal ? localItems : items),
    [activeId, lockLocal, localItems, items],
  );

  const getItemId = (item: string | Task, index: number): string => {
    return typeof item === "string" ? `draft-${index}` : item.id;
  };

  const itemIds = useMemo(
    () => displayItems.map((item, index) => getItemId(item, index)),
    [displayItems],
  );

  const isModalOpen = useIsAnyModalOpen();

  const mouseSensor = useSensor(MouseSensor, {
    activationConstraint: isDesktop
      ? { distance: 5 }
      : { delay: 250, tolerance: 5 },
  });
  const touchSensor = useSensor(TouchSensor, {
    activationConstraint: { delay: 250, tolerance: 5 },
  });
  const keyboardSensor = useSensor(KeyboardSensor, {
    coordinateGetter: sortableKeyboardCoordinates,
  });
  const sensors = useSensors(mouseSensor, touchSensor, keyboardSensor);
  const subtaskDndAnnouncements = useDndAnnouncements({
    itemNoun: "step",
    getLabel: (id) => subtasks?.find((s) => s.id === id)?.content,
  });

  // Cancel any in-flight subtask reorder immediately if a modal opens mid-interaction.
  useEffect(() => {
    if (isModalOpen && activeId) {
      setActiveId(null);
    }
  }, [isModalOpen, activeId]);

  const handleDragStart = (event: DragStartEvent) => {
    if (isModalOpen) return;
    setLocalItems(items);
    setActiveId(event.active.id as string);
    triggerHaptic("toggle");
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;

    if (!over || active.id === over.id) {
      setLockLocal(false);
      setLocalItems(items);
      setActiveId(null);
      return;
    }

    const currentList = localItems.length > 0 ? localItems : items;
    const oldIndex = currentList.findIndex(
      (it, idx) => getItemId(it, idx) === active.id,
    );
    const newIndex = currentList.findIndex(
      (it, idx) => getItemId(it, idx) === over.id,
    );

    if (oldIndex === -1 || newIndex === -1) {
      setActiveId(null);
      return;
    }

    const reordered = arrayMove(currentList, oldIndex, newIndex);
    setLocalItems(reordered);

    if (isDraftMode) {
      onDraftSubtasksChange?.(reordered as string[]);
      setActiveId(null);
    } else {
      setLockLocal(true);
      setActiveId(null);
      const pairs = computeReorderPairs(
        active.id as string,
        reordered.map((t) => (t as Task).id),
        items as Task[],
        true,
      );
      triggerHaptic("thud");
      reorderMutation.mutate(pairs, {
        onSettled: () => setLockLocal(false),
      });
    }
  };

  const activeContent = useMemo(() => {
    if (!activeId) return null;
    const item = displayItems.find(
      (it, idx) => getItemId(it, idx) === activeId,
    );
    if (!item) return null;
    return typeof item === "string" ? item : item.content;
  }, [activeId, displayItems]);

  const handleStartEdit = (id: string, content: string) => {
    setEditingId(id);
    setEditingContent(content);
  };

  const parseDraftIndex = (id: string): number =>
    parseInt(id.replace("draft-", ""), 10);

  const focusPreviousStepOrInput = (prevIndex: number) => {
    if (prevIndex >= 0 && prevIndex < items.length) {
      const prevItem = items[prevIndex];
      const prevId = getItemId(prevItem, prevIndex);
      const prevContent =
        typeof prevItem === "string" ? prevItem : prevItem.content;
      setEditingId(prevId);
      setEditingContent(prevContent ?? "");
    } else {
      newStepInputRef.current?.focus();
    }
  };

  const handleDeleteSubtask = (id: string) => {
    if (isDraftMode) {
      const index = parseDraftIndex(id);
      if (!isNaN(index)) {
        const deletedItem = draftSubtasks[index];
        const newDrafts = draftSubtasks.filter((_, i) => i !== index);
        onDraftSubtasksChange?.(newDrafts);
        notify("Step deleted", {
          action: {
            label: "Undo",
            onClick: () => {
              const restored = [...newDrafts];
              restored.splice(index, 0, deletedItem);
              onDraftSubtasksChange?.(restored);
            },
          },
        });
      }
    } else {
      deleteMutation.mutate(id);
    }
  };

  const handleToggleSubtask = (id: string, checked: boolean) => {
    if (isDraftMode) return;

    const completesEveryStep =
      checked &&
      items.every((item) =>
        typeof item === "string" ? true : item.id === id || item.is_completed,
      );

    triggerHaptic(completesEveryStep ? "success" : "toggle");
    toggleMutation.mutate({
      id,
      is_completed: checked,
    });
  };

  const handleSaveEdit = (id: string) => {
    if (editingId !== id) return;
    const trimmed = editingContent.trim();
    const wasUnreadable = displayItems.some(
      (it, idx) =>
        getItemId(it, idx) === id &&
        typeof it !== "string" &&
        it.content === null,
    );
    // An unreadable step opens empty, so leaving it empty is not a request to delete it.
    if (!trimmed && wasUnreadable) {
      setEditingId(null);
    } else if (!trimmed) {
      // Revert to original content rather than deleting
      setEditingId(null);
    } else if (isDraftMode) {
      const index = parseDraftIndex(id);
      if (!isNaN(index)) {
        onDraftSubtasksChange?.(
          draftSubtasks.map((item, i) => (i === index ? trimmed : item)),
        );
      }
    } else {
      updateMutation.mutate({
        id,
        content: trimmed,
      });
    }
    setEditingId(null);
  };

  const handleAddSubtask = (e?: React.FormEvent) => {
    e?.preventDefault();
    const content = newSubtaskContent.trim();
    if (!content) return;

    setNewSubtaskContent("");

    if (isDraftMode) {
      onDraftSubtasksChange?.([...draftSubtasks, content]);
    } else {
      createMutation.mutate({
        content,
        project_id: projectId || undefined,
        parent_id: taskId,
        priority: 4,
      });
    }
    newStepInputRef.current?.focus();
  };

  const handleNewStepPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData?.getData("text");
    if (!text || !/[\r\n]/.test(text)) return;

    const parsed = parseChecklistPaste(text);
    if (parsed.items.length < 2) return;

    e.preventDefault();
    setNewSubtaskContent("");

    if (isDraftMode) {
      onDraftSubtasksChange?.([...draftSubtasks, ...parsed.items]);
    } else {
      createManyMutation.mutate(
        parsed.items.map((content) => ({
          content,
          project_id: projectId || undefined,
          parent_id: taskId,
          priority: 4,
        })),
      );
    }

    notify(formatChecklistPasteToast(parsed.items.length, parsed.truncated));
    newStepInputRef.current?.focus();
  };

  const handleNewStepKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      if (e.metaKey || e.ctrlKey) {
        return;
      }
      e.preventDefault();
      if (newSubtaskContent.trim()) {
        handleAddSubtask();
      } else {
        onCollapse?.();
      }
    } else if (e.key === "Backspace") {
      if (!newSubtaskContent) {
        e.preventDefault();
        if (onCollapse) {
          onCollapse();
        } else {
          newStepInputRef.current?.blur();
        }
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setNewSubtaskContent("");
      newStepInputRef.current?.blur();
    }
  };

  const handleEditKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    id: string,
    index: number,
  ) => {
    if (e.key === "Enter") {
      if (e.metaKey || e.ctrlKey) {
        return;
      }
      e.preventDefault();
      handleSaveEdit(id);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setEditingId(null);
    } else if (e.key === "Backspace") {
      if (editingContent === "") {
        e.preventDefault();
        handleDeleteSubtask(id);
        setEditingId(null);
        focusPreviousStepOrInput(index - 1);
      }
    }
  };

  const isChecklistMode = mode === "checklist";

  const rows = displayItems.map((item, index) => {
    const id = getItemId(item, index);
    const content = typeof item === "string" ? item : item.content;
    const isCompleted = typeof item === "string" ? false : item.is_completed;
    const isEditing = editingId === id;

    if (isChecklistMode) {
      return (
        <ChecklistSubtaskItem
          key={id}
          id={id}
          content={content}
          isCompleted={isCompleted}
          isDraftMode={isDraftMode}
          onToggle={handleToggleSubtask}
        />
      );
    }

    const rowProps: SubtaskRowProps = {
      id,
      index,
      content,
      isCompleted,
      isDraftMode,
      isEditing,
      editingContent,
      isDesktop,
      isDndDisabled: isModalOpen,
      onStartEdit: handleStartEdit,
      onSaveEdit: handleSaveEdit,
      onDelete: handleDeleteSubtask,
      onToggle: handleToggleSubtask,
      onEditingContentChange: setEditingContent,
      onEditKeyDown: handleEditKeyDown,
    };

    if (allowReorder) {
      return <SortableSubtaskItem key={id} {...rowProps} />;
    }

    return <StaticSubtaskItem key={id} {...rowProps} />;
  });

  return (
    <div
      className="w-full space-y-0.5 py-0.5"
      data-testid={isChecklistMode ? "subtask-checklist" : undefined}
    >
      {allowReorder && !isChecklistMode ? (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
          onDragCancel={() => setActiveId(null)}
          accessibility={{
            screenReaderInstructions: DND_SCREEN_READER_INSTRUCTIONS,
            announcements: subtaskDndAnnouncements,
          }}
          measuring={{
            droppable: { strategy: MeasuringStrategy.WhileDragging },
          }}
        >
          <SortableContext
            items={itemIds}
            strategy={verticalListSortingStrategy}
          >
            {rows}
          </SortableContext>

          {typeof document !== "undefined" &&
            createPortal(
              <DragOverlay
                dropAnimation={{
                  duration: 0,
                  sideEffects: defaultDropAnimationSideEffects({
                    styles: { active: { opacity: "0.5" } },
                  }),
                }}
              >
                {activeContent && (
                  <div className="flex min-h-11 items-center gap-2.5 py-1.5 px-3 bg-background rounded-lg border border-border shadow-sm">
                    <DragHandle
                      variant={isDesktop ? "desktop" : "mobile"}
                      className="shrink-0 opacity-100"
                    />
                    <Checkbox
                      checked={false}
                      disabled
                      aria-label={`Step "${activeContent}"`}
                      className={cn(
                        "mt-0.5 h-3.5 w-3.5 !rounded-[3.5px] border",
                        priorityCheckboxClasses[4],
                      )}
                    />
                    <span className="flex-1 text-[14px] leading-snug truncate">
                      {activeContent}
                    </span>
                  </div>
                )}
              </DragOverlay>,
              document.body,
            )}
        </DndContext>
      ) : (
        rows
      )}

      {!isChecklistMode && (
        <div className="flex items-center gap-2.5 px-2 pt-1 group">
          <button
            type="button"
            aria-label="Add step"
            disabled={!newSubtaskContent.trim()}
            className={cn(
              "relative flex items-center justify-center w-3.5 h-3.5 shrink-0 text-muted-foreground group-focus-within:text-brand hover:text-brand disabled:hover:text-muted-foreground transition-colors",
              !isDesktop && touchTargetClasses.default,
            )}
            onClick={() => handleAddSubtask()}
          >
            <Plus className="h-3 w-3" strokeWidth={2.25} />
          </button>
          <Input
            ref={newStepInputRef}
            value={newSubtaskContent}
            onChange={(e) => setNewSubtaskContent(e.target.value)}
            onKeyDown={handleNewStepKeyDown}
            onPaste={handleNewStepPaste}
            placeholder="Add a step..."
            aria-label="Add a step"
            className="flex-1 h-8 text-[13px] bg-transparent border-none shadow-none focus-visible:ring-0 placeholder:text-muted-foreground transition-colors p-0"
          />
        </div>
      )}

      {isBoundCalDavProject && (
        <p className="px-2 pt-1 text-[11px] text-muted-foreground">
          Not synced to CalDAV — Steps stay local in Kagelin.
        </p>
      )}
    </div>
  );
}
