"use client";

import { cn } from "@/lib/utils";
import { usePathname, useSearchParams } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { useState, useSyncExternalStore } from "react";
import packageJson from "../../../package.json";
const { version } = packageJson;
import type { Project } from "@/lib/types/task";
import {
  SIDEBAR_COLLAPSE,
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarHeader,
  SidebarFooter,
  SidebarSeparator,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import {
  CheckSquare,
  Calendar,
  BarChart3,
  Layers,
  Timer,
  Settings,
  Plus,
  Inbox,
  FolderKanban,
  ChevronDown,
  Trash2,
  ArchiveRestore,
  EllipsisVertical,
  Pencil,
  Sparkles,
  Search,
  Keyboard,
  ShieldCheck,
  HardDrive,
  AlertTriangle,
  RefreshCw,
} from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { useEncryptionGate } from "@/lib/hooks/useEncryptionGate";
import { useIsOnline } from "@/lib/hooks/useIsOnline";
import { usePendingMutationCount } from "@/lib/hooks/usePendingMutationCount";
import { OwnershipInspectorDialog } from "@/components/layout/OwnershipInspectorDialog";
import { isSelfHostedMode } from "@/lib/data";
import { formatModChord } from "@/lib/utils/platform";
import { KeyHint } from "@/components/ui/key-hint";
import { useCompletedTasks } from "@/components/CompletedTasksProvider";
import { useProjects } from "@/lib/hooks/useProjects";
import { useProjectActions } from "@/components/ProjectActionsProvider";
import { useUiStore } from "@/lib/store/uiStore";
import { useConflictCopies } from "@/lib/sync/conflict-copies";
import { useHaptic } from "@/lib/hooks/useHaptic";
import { runAfterModalBack } from "@/lib/hooks/useBackNavigation";
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerDescription,
  DrawerFooter,
  DrawerClose,
} from "@/components/ui/drawer";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import {
  ReadableText,
  UNREADABLE_LABEL,
} from "@/components/encryption/ReadableText";

// Static exports omit `prefetch={true}` to avoid Next.js 16's broken full-prefetch path.
const LINK_PREFETCH =
  isSelfHostedMode() || process.env.NEXT_PUBLIC_IS_CAPACITOR === "true"
    ? undefined
    : true;

const mainNavItems = [
  {
    label: "All Tasks",
    icon: CheckSquare,
    path: "/",
    isAction: false,
    shortcut: "1",
  },
  {
    label: "Habits",
    icon: Layers,
    path: "/habits",
    isAction: false,
    shortcut: "2",
  },
  {
    label: "Calendar",
    icon: Calendar,
    path: "/calendar",
    isAction: false,
    shortcut: "3",
  },
  {
    label: "Stats",
    icon: BarChart3,
    path: "/stats",
    isAction: false,
    shortcut: "4",
  },
];

const secondaryNavItems = [
  {
    label: "Focus",
    icon: Timer,
    path: "/focus",
    isAction: false,
    shortcut: "5",
  },
  {
    label: "Settings",
    icon: Settings,
    path: "/settings",
    isAction: false,
    shortcut: "6",
  },
];

const subscribeNever = () => () => {};

// Nav keys stay hidden until hover so six digits don't crowd the sidebar;
// Search and Shortcuts pass `always` because their key is the point.
function NavKey({ keys, always }: { keys: string; always?: boolean }) {
  return (
    <KeyHint
      aria-hidden="true"
      className={cn(
        "pl-2 transition-opacity duration-150 ease-seijaku motion-reduce:transition-none",
        !always &&
          "opacity-0 group-hover/menu-item:opacity-100 group-has-[:focus-visible]/menu-item:opacity-100",
      )}
    >
      {keys}
    </KeyHint>
  );
}

interface AppSidebarProps {
  onOpenSearch: () => void;
}

export function AppSidebar({ onOpenSearch }: AppSidebarProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { isMobile, setOpenMobile } = useSidebar();
  const { openSheet } = useCompletedTasks();
  const { data: projects } = useProjects();
  const { openCreateProject, openEditProject, openDeleteProject } =
    useProjectActions();
  const isProjectsOpen = useUiStore((state) => state.isProjectsOpen);
  const toggleProjectsOpen = useUiStore((state) => state.toggleProjectsOpen);
  const hasChangelogUpdate = useUiStore((state) => state.hasChangelogUpdate);
  const setChangelogOpen = useUiStore((state) => state.setChangelogOpen);
  const setShortcutsHelpOpen = useUiStore(
    (state) => state.setShortcutsHelpOpen,
  );
  const setConflictReviewOpen = useUiStore(
    (state) => state.setConflictReviewOpen,
  );
  const conflictCount = useConflictCopies().length;
  const { trigger } = useHaptic();
  const searchKey = useSyncExternalStore(
    subscribeNever,
    () => formatModChord("K"),
    () => "Ctrl+K",
  );

  const [mobileActionProject, setMobileActionProject] =
    useState<Project | null>(null);
  const setArchivedProjectsOpen = useUiStore((s) => s.setArchivedProjectsOpen);

  const { isGuestMode } = useAuth();
  const { status: encryptionStatus } = useEncryptionGate();
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const isOnline = useIsOnline();
  const pendingMutationCount = usePendingMutationCount();
  const hasQueuedMutations = !isGuestMode && pendingMutationCount > 0;

  const ownershipMeta = !isOnline
    ? {
        icon: HardDrive,
        iconClass: "text-muted-foreground",
        label: "Offline",
        status: hasQueuedMutations ? `${pendingMutationCount} queued` : "Local",
      }
    : hasQueuedMutations
      ? {
          icon: RefreshCw,
          iconClass: "text-muted-foreground",
          label: "Syncing",
          status: `${pendingMutationCount} queued`,
        }
      : isSelfHostedMode() && !isGuestMode
        ? {
            icon: HardDrive,
            iconClass: "text-muted-foreground",
            label: "Self-hosted",
            status: "Server-persisted",
          }
        : isGuestMode || encryptionStatus === "not-applicable"
          ? {
              icon: HardDrive,
              iconClass: "text-muted-foreground",
              label: "Local data",
              status: "On device",
            }
          : {
              icon: ShieldCheck,
              iconClass: "text-muted-foreground",
              label: "Encrypted",
              status: "Cloud-persisted",
            };

  const OwnershipIcon = ownershipMeta.icon;

  const currentProjectId = searchParams.get("project");

  const handleMobileRouteIntent = () => {
    trigger("toggle");
    // Let the route change close the mobile sidebar via SidebarProvider.
    // Closing it on a timer can race the sheet's history cleanup and cancel navigation.
  };

  return (
    <>
      <Sidebar variant="sidebar" collapsible="icon" className="h-screen">
        <SidebarHeader>
          <div className="flex items-center py-2 h-14 pl-0.5">
            {/* Logo — always in-flow, left-aligned matching nav icons */}
            <Image
              src="/kagelin-icon.png"
              alt="Kagelin"
              width={32}
              height={32}
              priority
              className="h-8 w-8 rounded-lg shrink-0"
            />
            {/* Label + trigger hidden when collapsed (matching nav item pattern) */}
            <div
              className={cn(
                "flex items-center justify-between ml-2 flex-1",
                SIDEBAR_COLLAPSE.hideContent,
              )}
            >
              <span className="type-h2 whitespace-nowrap">Kagelin</span>
              <SidebarTrigger className="h-9 w-9 shrink-0 active:scale-95 transition-[color,background-color,border-color,transform] duration-150 [&_svg]:stroke-[2.25px]" />
            </div>
          </div>
        </SidebarHeader>

        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupContent>
              <nav aria-label="Primary">
                <SidebarMenu>
                  {!isMobile && (
                    <SidebarMenuItem>
                      <SidebarMenuButton
                        onClick={() => {
                          trigger("toggle");
                          onOpenSearch();
                        }}
                        tooltip={`Search · ${searchKey}`}
                        aria-keyshortcuts="Control+K Meta+K"
                      >
                        <div className="flex items-center justify-center w-5 h-5 shrink-0">
                          <Search className="h-4 w-4" strokeWidth={2.25} />
                        </div>
                        <span className="flex flex-1 items-center">
                          Search
                          <NavKey keys={searchKey} always />
                        </span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  )}
                  {mainNavItems
                    .filter((item) => {
                      if (isMobile) {
                        return (
                          item.label !== "Habits" &&
                          item.label !== "Stats" &&
                          item.label !== "Calendar"
                        );
                      }
                      return true;
                    })
                    .map((item) => {
                      const Icon = item.icon;
                      const isActive =
                        item.label === "All Tasks"
                          ? pathname === item.path &&
                            (!currentProjectId || currentProjectId === "all")
                          : pathname === item.path && !item.isAction;
                      return (
                        <SidebarMenuItem key={item.label}>
                          <SidebarMenuButton
                            asChild
                            isActive={isActive}
                            tooltip={`${item.label} · ${item.shortcut}`}
                          >
                            <Link
                              aria-keyshortcuts={item.shortcut}
                              prefetch={LINK_PREFETCH}
                              href={
                                item.label === "All Tasks"
                                  ? "/?project=all"
                                  : item.path
                              }
                              onClick={(e) => {
                                if (item.isAction) {
                                  trigger("toggle");
                                  e.preventDefault();
                                  openSheet();
                                  if (isMobile) setOpenMobile(false);
                                } else {
                                  handleMobileRouteIntent();
                                }
                              }}
                            >
                              <div className="flex items-center justify-center w-5 h-5 shrink-0">
                                <Icon
                                  className={cn(
                                    "h-4 w-4",
                                    isActive && "text-brand-text",
                                  )}
                                  strokeWidth={2.25}
                                />
                              </div>
                              <span className="flex flex-1 items-center">
                                {item.label}
                                {!isMobile && <NavKey keys={item.shortcut} />}
                              </span>
                            </Link>
                          </SidebarMenuButton>
                        </SidebarMenuItem>
                      );
                    })}
                </SidebarMenu>
              </nav>
            </SidebarGroupContent>
          </SidebarGroup>

          <SidebarSeparator />

          {/* Projects Section */}
          <SidebarGroup>
            <SidebarGroupLabel
              className="cursor-pointer text-sidebar-foreground [&_svg]:opacity-100"
              onClick={() => {
                trigger("toggle");
                toggleProjectsOpen();
              }}
            >
              <FolderKanban strokeWidth={2.25} />
              <span className="flex-1">Projects</span>
              <ChevronDown
                className={`h-4 w-4 shrink-0 transition-transform ${
                  isProjectsOpen ? "" : "-rotate-90"
                }`}
                strokeWidth={2.25}
              />
              <button
                type="button"
                title="Add Project"
                aria-label="Add Project"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-sidebar-foreground outline-none ring-sidebar-ring transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2"
                onClick={(e) => {
                  e.stopPropagation();
                  trigger("toggle");
                  openCreateProject();
                }}
              >
                <Plus className="h-5 w-5 md:h-4 md:w-4" strokeWidth={2.25} />
              </button>
            </SidebarGroupLabel>
            <div
              className={cn(
                "grid transition-[grid-template-rows,opacity] duration-300 ease-seijaku",
                isProjectsOpen
                  ? "grid-rows-[1fr] opacity-100"
                  : "grid-rows-[0fr] opacity-0",
              )}
            >
              <div className="overflow-hidden">
                <SidebarGroupContent>
                  <SidebarMenu className="pl-2 group-data-[collapsible=icon]:pl-0">
                    {/* Inbox */}
                    <SidebarMenuItem>
                      <SidebarMenuButton
                        asChild
                        isActive={currentProjectId === "inbox"}
                        tooltip="Inbox"
                      >
                        <Link
                          href="/?project=inbox"
                          onClick={() => {
                            handleMobileRouteIntent();
                          }}
                        >
                          <div className="flex items-center justify-center w-5 h-5 shrink-0">
                            <Inbox
                              className={cn(
                                "h-4 w-4",
                                currentProjectId === "inbox" &&
                                  "text-brand-text",
                              )}
                              strokeWidth={2.25}
                            />
                          </div>
                          <span>Inbox</span>
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>

                    {/* User Projects */}
                    {projects
                      ?.filter((p) => !p.is_inbox)
                      .map((project) => (
                        <SidebarMenuItem key={project.id} className="relative">
                          <SidebarMenuButton
                            asChild
                            isActive={currentProjectId === project.id}
                            tooltip={project.name ?? UNREADABLE_LABEL}
                            className="peer"
                          >
                            <Link
                              href={`/?project=${project.id}`}
                              onClick={() => {
                                handleMobileRouteIntent();
                              }}
                            >
                              <div className="flex items-center justify-center w-5 h-5 shrink-0">
                                <div
                                  className="h-3 w-3 rounded-full"
                                  style={{ backgroundColor: project.color }}
                                />
                              </div>
                              <span className="truncate">
                                <ReadableText text={project.name} />
                              </span>
                            </Link>
                          </SidebarMenuButton>

                          {/* Project Actions */}
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <SidebarMenuAction
                                showOnHover={!isMobile}
                                className="peer-data-[active=true]/menu-button:text-sidebar-accent-foreground group-data-[collapsible=icon]:hidden"
                                onClick={(e) => {
                                  if (isMobile) {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    trigger("toggle");
                                    setMobileActionProject(project);
                                  }
                                }}
                              >
                                <EllipsisVertical
                                  className="h-4 w-4"
                                  strokeWidth={2.25}
                                />
                                <span className="sr-only">More</span>
                              </SidebarMenuAction>
                            </DropdownMenuTrigger>
                            {!isMobile && (
                              <DropdownMenuContent
                                side="right"
                                align="start"
                                className="w-48"
                              >
                                <DropdownMenuItem
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    trigger("toggle");
                                    openEditProject(project);
                                  }}
                                  className="flex items-center gap-2"
                                >
                                  <Pencil
                                    className="h-4 w-4"
                                    strokeWidth={2.25}
                                  />
                                  <span>Edit Project</span>
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    trigger("thud");
                                    openDeleteProject(project);
                                  }}
                                  className="flex items-center gap-2"
                                >
                                  <Trash2
                                    className="h-4 w-4"
                                    strokeWidth={2.25}
                                  />
                                  <span>Delete Project</span>
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            )}
                          </DropdownMenu>
                        </SidebarMenuItem>
                      ))}

                    {/* Archived Projects */}
                    <SidebarMenuItem>
                      <SidebarMenuButton
                        onClick={() => {
                          trigger("toggle");
                          setArchivedProjectsOpen(true);
                        }}
                        tooltip="Archived Projects"
                      >
                        <div className="flex items-center justify-center w-5 h-5 shrink-0">
                          <ArchiveRestore
                            className="h-4 w-4"
                            strokeWidth={2.25}
                          />
                        </div>
                        <span className="truncate">Archived Projects</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  </SidebarMenu>
                </SidebarGroupContent>
              </div>
            </div>
          </SidebarGroup>

          <SidebarGroup>
            <SidebarGroupContent>
              <SidebarMenu>
                {secondaryNavItems.map((item) => {
                  const Icon = item.icon;
                  const isActive = pathname === item.path;
                  return (
                    <SidebarMenuItem key={item.label}>
                      <SidebarMenuButton
                        asChild
                        isActive={isActive}
                        tooltip={`${item.label} · ${item.shortcut}`}
                      >
                        <Link
                          aria-keyshortcuts={item.shortcut}
                          prefetch={LINK_PREFETCH}
                          href={item.path}
                          onClick={() => {
                            handleMobileRouteIntent();
                          }}
                        >
                          <div className="flex items-center justify-center w-5 h-5 shrink-0">
                            <Icon
                              className={cn(
                                "h-4 w-4",
                                isActive && "text-brand-text",
                              )}
                              strokeWidth={2.25}
                            />
                          </div>
                          <span className="flex flex-1 items-center">
                            {item.label}
                            {!isMobile && <NavKey keys={item.shortcut} />}
                          </span>
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>

        <SidebarFooter className="border-t border-border overflow-hidden p-2">
          {!isMobile && (
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  onClick={() => {
                    trigger("toggle");
                    setShortcutsHelpOpen(true);
                  }}
                  tooltip="Keyboard shortcuts · ?"
                  aria-label="Keyboard shortcuts"
                  aria-keyshortcuts="?"
                  className="text-foreground/70"
                >
                  <div className="flex items-center justify-center w-5 h-5 shrink-0">
                    <Keyboard className="h-4 w-4" strokeWidth={2.25} />
                  </div>
                  <span className="flex flex-1 items-center">
                    Shortcuts
                    <NavKey keys="?" always />
                  </span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          )}

          {!isMobile && hasChangelogUpdate && (
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  onClick={() => setChangelogOpen(true)}
                  tooltip="What's New"
                  className="text-foreground/70"
                >
                  <div className="relative flex items-center justify-center w-5 h-5 shrink-0">
                    <Sparkles className="h-4 w-4" strokeWidth={2.25} />
                    <span className="absolute -top-1 -right-1 h-1.5 w-1.5 rounded-full bg-brand animate-pulse motion-reduce:animate-none" />
                  </div>
                  <span>What&apos;s New</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          )}

          {conflictCount > 0 && (
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  onClick={() => {
                    trigger("toggle");
                    if (isMobile) {
                      setOpenMobile(false);
                      runAfterModalBack(() => setConflictReviewOpen(true));
                    } else {
                      setConflictReviewOpen(true);
                    }
                  }}
                  tooltip={`${conflictCount} ${conflictCount === 1 ? "conflict" : "conflicts"}`}
                  aria-label={`Review ${conflictCount} ${conflictCount === 1 ? "conflict" : "conflicts"}`}
                  className="text-foreground/80 bg-muted hover:bg-muted/90"
                >
                  <div className="flex items-center justify-center w-5 h-5 shrink-0">
                    <AlertTriangle
                      className="h-4 w-4 text-foreground/70"
                      strokeWidth={2.25}
                    />
                  </div>
                  <span className="truncate">
                    {conflictCount}{" "}
                    {conflictCount === 1 ? "conflict" : "conflicts"}
                  </span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          )}

          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                onClick={() => {
                  trigger("toggle");
                  if (isMobile) {
                    setOpenMobile(false);
                    runAfterModalBack(() => setInspectorOpen(true));
                  } else {
                    setInspectorOpen(true);
                  }
                }}
                tooltip={`${ownershipMeta.label} · ${ownershipMeta.status}`}
                aria-label={`Data & Ownership: ${ownershipMeta.label} · ${ownershipMeta.status}`}
                className="text-foreground/70"
              >
                <div className="flex items-center justify-center w-5 h-5 shrink-0">
                  <OwnershipIcon
                    className={cn("h-4 w-4", ownershipMeta.iconClass)}
                    strokeWidth={2.25}
                  />
                </div>
                <span className="truncate">
                  {ownershipMeta.label}
                  {hasQueuedMutations && (
                    <span className="text-muted-foreground">
                      {" · "}
                      {ownershipMeta.status}
                    </span>
                  )}
                </span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>

          <div
            className={cn(
              "relative flex flex-col justify-center",
              isMobile ? "px-2 py-1.5" : "h-9 px-2",
            )}
          >
            {!isMobile && (
              <div className="absolute inset-x-0 flex justify-center w-full transition-opacity duration-200 ease-seijaku group-data-[state=expanded]:opacity-0 group-data-[state=expanded]:pointer-events-none">
                <SidebarTrigger className="h-9 w-9 active:scale-95 transition-[color,background-color,border-color,transform] duration-150" />
              </div>
            )}

            <div
              className={cn(
                "w-full transition-opacity duration-200 ease-seijaku flex items-center gap-1.5",
                !isMobile &&
                  "group-data-[state=collapsed]:opacity-0 group-data-[state=collapsed]:pointer-events-none",
              )}
            >
              <span className="text-[11px] font-mono tabular-nums font-medium text-muted-foreground tracking-tight whitespace-nowrap leading-none">
                v{version}
              </span>
              {version.includes("preview") && (
                <span className="shrink-0 px-1.5 py-0.5 rounded-[3px] bg-brand/10 text-brand-text text-[9px] font-bold uppercase tracking-[0.08em] border border-brand/20 leading-none">
                  Preview
                </span>
              )}
            </div>
          </div>
        </SidebarFooter>
      </Sidebar>

      {/* Mobile Project Action Drawer */}
      <Drawer
        open={!!mobileActionProject}
        onOpenChange={(open) => !open && setMobileActionProject(null)}
      >
        <DrawerContent>
          <DrawerHeader className="text-left">
            <DrawerTitle>
              {mobileActionProject && (
                <ReadableText text={mobileActionProject.name} />
              )}
            </DrawerTitle>
            <DrawerDescription>What would you like to do?</DrawerDescription>
          </DrawerHeader>
          <DrawerFooter className="pt-2">
            <DrawerClose asChild>
              <Button
                variant="outline"
                className="w-full"
                onClick={() => {
                  trigger("toggle");
                  setMobileActionProject(null);
                  if (mobileActionProject) openEditProject(mobileActionProject);
                }}
              >
                Edit Project
              </Button>
            </DrawerClose>
            <DrawerClose asChild>
              <Button
                variant="destructive"
                className="w-full"
                onClick={() => {
                  trigger("thud");
                  setMobileActionProject(null);
                  if (mobileActionProject)
                    openDeleteProject(mobileActionProject);
                }}
              >
                Delete Project
              </Button>
            </DrawerClose>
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

      <OwnershipInspectorDialog
        open={inspectorOpen}
        onOpenChange={setInspectorOpen}
        encryptionStatus={encryptionStatus}
      />
    </>
  );
}
