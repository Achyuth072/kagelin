"use client";

import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import {
  useArchiveProject,
  useMoveTasksToInbox,
  useDeleteProjectTasks,
  useHardDeleteProject,
  useUnlinkProject,
  useDeleteProjectWithRemoteTasks,
} from "@/lib/hooks/useProjectMutations";
import { useExternalCalendars } from "@/lib/hooks/useExternalCalendars";
import type { Project } from "@/lib/types/task";
import { useHaptic } from "@/lib/hooks/useHaptic";
import { useEffect } from "react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { Button } from "@/components/ui/button";
import { useBackNavigation } from "@/lib/hooks/useBackNavigation";
import { useState } from "react";
import { Loader2, Archive, Inbox, Trash2, Unlink } from "lucide-react";
import { UNREADABLE_LABEL } from "@/components/encryption/ReadableText";

interface DeleteProjectDialogProps {
  project: Project | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type ActiveAction =
  "keep" | "inbox" | "delete" | "unlink" | "delete_remote" | null;

export function DeleteProjectDialog({
  project,
  open,
  onOpenChange,
}: DeleteProjectDialogProps) {
  const isDesktop = useMediaQuery("(min-width: 641px)");
  const archiveProject = useArchiveProject();
  const moveTasksToInbox = useMoveTasksToInbox();
  const deleteProjectTasks = useDeleteProjectTasks();
  const hardDeleteProject = useHardDeleteProject();
  const unlinkProject = useUnlinkProject();
  const deleteProjectWithRemoteTasks = useDeleteProjectWithRemoteTasks();
  const { data: externalCalendars = [] } = useExternalCalendars();
  const { trigger } = useHaptic();

  const [activeAction, setActiveAction] = useState<ActiveAction>(null);
  const isPending =
    archiveProject.isPending ||
    moveTasksToInbox.isPending ||
    deleteProjectTasks.isPending ||
    hardDeleteProject.isPending ||
    unlinkProject.isPending ||
    deleteProjectWithRemoteTasks.isPending;

  const isBoundToCalDav = Boolean(
    project &&
    externalCalendars.some(
      (c) =>
        c.component_type === "vtodo" &&
        c.linked_project_id === project.id &&
        c.sync_enabled,
    ),
  );

  // Handle back navigation on mobile to close drawer instead of navigating away
  useBackNavigation(open && !isDesktop, () => onOpenChange(false));

  // Haptic on open
  useEffect(() => {
    if (open) trigger("thud");
  }, [open, trigger]);

  // Reset activeAction when dialog closes or opens
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (!open) {
      setActiveAction(null);
    }
  }

  // Close on success
  useEffect(() => {
    if (
      (archiveProject.isSuccess ||
        hardDeleteProject.isSuccess ||
        deleteProjectWithRemoteTasks.isSuccess) &&
      activeAction
    ) {
      onOpenChange(false);
    }
  }, [
    archiveProject.isSuccess,
    hardDeleteProject.isSuccess,
    deleteProjectWithRemoteTasks.isSuccess,
    activeAction,
    onOpenChange,
  ]);

  if (!project) return null;

  const handleKeepArchived = async () => {
    setActiveAction("keep");
    await archiveProject.mutateAsync(project.id);
    trigger("success");
  };

  const handleInbox = async () => {
    setActiveAction("inbox");
    await moveTasksToInbox.mutateAsync(project.id);
    await archiveProject.mutateAsync(project.id);
    trigger("success");
  };

  const handleDeleteAll = async () => {
    setActiveAction("delete");
    await deleteProjectTasks.mutateAsync(project.id);
    await hardDeleteProject.mutateAsync(project.id);
    trigger("success");
  };

  const handleUnlinkFirst = async () => {
    setActiveAction("unlink");
    await unlinkProject.mutateAsync(project.id);
    await deleteProjectTasks.mutateAsync(project.id);
    await hardDeleteProject.mutateAsync(project.id);
    trigger("success");
  };

  const handleDeleteRemoteTasks = async () => {
    setActiveAction("delete_remote");
    await deleteProjectWithRemoteTasks.mutateAsync(project.id);
    trigger("success");
  };

  const description = isBoundToCalDav
    ? `"${project.name ?? UNREADABLE_LABEL}" is synced with a CalDAV task list. Unlink first to preserve remote tasks, or delete remote tasks on the server.`
    : `Are you sure you want to delete "${project.name ?? UNREADABLE_LABEL}"? Choose what happens to its tasks.`;

  if (isDesktop) {
    return (
      <AlertDialog open={open} onOpenChange={onOpenChange}>
        <AlertDialogContent
          aria-describedby="delete-project-description"
          className="sm:max-w-xl"
        >
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Project</AlertDialogTitle>
            <AlertDialogDescription id="delete-project-description">
              {description}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              onClick={() => {
                trigger("tick");
                onOpenChange(false);
              }}
            >
              Cancel
            </AlertDialogCancel>
            <Button
              variant="outline"
              disabled={isPending}
              onClick={handleKeepArchived}
              className="gap-2"
            >
              {activeAction === "keep" ? (
                <Loader2 className="h-4 w-4 animate-spin" strokeWidth={2.25} />
              ) : (
                <Archive
                  className="h-4 w-4 text-muted-foreground"
                  strokeWidth={2.25}
                />
              )}
              Keep Archived
            </Button>
            <Button
              variant="outline"
              disabled={isPending}
              onClick={handleInbox}
              className="gap-2"
            >
              {activeAction === "inbox" ? (
                <Loader2 className="h-4 w-4 animate-spin" strokeWidth={2.25} />
              ) : (
                <Inbox
                  className="h-4 w-4 text-muted-foreground"
                  strokeWidth={2.25}
                />
              )}
              Move to Inbox
            </Button>
            {isBoundToCalDav ? (
              <>
                <Button
                  variant="outline"
                  disabled={isPending}
                  onClick={handleUnlinkFirst}
                  className="gap-2"
                >
                  {activeAction === "unlink" ? (
                    <Loader2
                      className="h-4 w-4 animate-spin"
                      strokeWidth={2.25}
                    />
                  ) : (
                    <Unlink
                      className="h-4 w-4 text-muted-foreground"
                      strokeWidth={2.25}
                    />
                  )}
                  Unlink first
                </Button>
                <Button
                  variant="destructive"
                  onClick={handleDeleteRemoteTasks}
                  disabled={isPending}
                  className="gap-2"
                >
                  {activeAction === "delete_remote" ? (
                    <Loader2
                      className="h-4 w-4 animate-spin"
                      strokeWidth={2.25}
                    />
                  ) : (
                    <Trash2 className="h-4 w-4" strokeWidth={2.25} />
                  )}
                  Delete remote tasks
                </Button>
              </>
            ) : (
              <Button
                variant="destructive"
                onClick={handleDeleteAll}
                disabled={isPending}
                className="gap-2"
              >
                {activeAction === "delete" ? (
                  <Loader2
                    className="h-4 w-4 animate-spin"
                    strokeWidth={2.25}
                  />
                ) : (
                  <Trash2 className="h-4 w-4" strokeWidth={2.25} />
                )}
                Delete
              </Button>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    );
  }

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent>
        <DrawerHeader className="text-left">
          <DrawerTitle>Delete Project</DrawerTitle>
          <DrawerDescription>{description}</DrawerDescription>
        </DrawerHeader>
        <DrawerFooter className="pt-2">
          {isBoundToCalDav ? (
            <>
              <Button
                onClick={handleDeleteRemoteTasks}
                variant="destructive"
                className="w-full gap-3"
                disabled={isPending}
              >
                {activeAction === "delete_remote" ? (
                  <Loader2
                    className="h-4 w-4 animate-spin"
                    strokeWidth={2.25}
                  />
                ) : (
                  <Trash2 className="h-4 w-4" strokeWidth={2.25} />
                )}
                <span>Delete remote tasks</span>
              </Button>
              <Button
                variant="outline"
                className="w-full gap-3"
                disabled={isPending}
                onClick={handleUnlinkFirst}
              >
                {activeAction === "unlink" ? (
                  <Loader2
                    className="h-4 w-4 animate-spin"
                    strokeWidth={2.25}
                  />
                ) : (
                  <Unlink
                    className="h-4 w-4 text-muted-foreground"
                    strokeWidth={2.25}
                  />
                )}
                <span>Unlink first</span>
              </Button>
            </>
          ) : (
            <Button
              onClick={handleDeleteAll}
              variant="destructive"
              className="w-full gap-3"
              disabled={isPending}
            >
              {activeAction === "delete" ? (
                <Loader2 className="h-4 w-4 animate-spin" strokeWidth={2.25} />
              ) : (
                <Trash2 className="h-4 w-4" strokeWidth={2.25} />
              )}
              <span>Delete All Tasks</span>
            </Button>
          )}
          <Button
            variant="outline"
            className="w-full gap-3"
            disabled={isPending}
            onClick={handleInbox}
          >
            {activeAction === "inbox" ? (
              <Loader2 className="h-4 w-4 animate-spin" strokeWidth={2.25} />
            ) : (
              <Inbox
                className="h-4 w-4 text-muted-foreground"
                strokeWidth={2.25}
              />
            )}
            <span>Move to Inbox</span>
          </Button>
          <Button
            variant="outline"
            className="w-full gap-3"
            disabled={isPending}
            onClick={handleKeepArchived}
          >
            {activeAction === "keep" ? (
              <Loader2 className="h-4 w-4 animate-spin" strokeWidth={2.25} />
            ) : (
              <Archive
                className="h-4 w-4 text-muted-foreground"
                strokeWidth={2.25}
              />
            )}
            <span>Keep Archived</span>
          </Button>
          <DrawerClose asChild>
            <Button
              variant="outline"
              className="w-full"
              onClick={() => trigger("tick")}
            >
              Cancel
            </Button>
          </DrawerClose>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}
