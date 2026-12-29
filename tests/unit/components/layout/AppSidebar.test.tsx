import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
  useMutation,
} from "@tanstack/react-query";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { AppSidebar } from "@/components/layout/AppSidebar";

const mockUseAuth = vi.fn();
const mockUseEncryptionGate = vi.fn();
const mockUseSidebar = vi.fn(() => ({
  isMobile: false,
  setOpenMobile: vi.fn(),
}));
const mockOwnershipInspector = vi.fn((_props: { open: boolean }) => null);
const mockUseConflictCopies = vi.fn(() => [] as Array<{ key: string }>);
const mockOpenCreateProject = vi.fn();
const mockOpenEditProject = vi.fn();
const mockOpenDeleteProject = vi.fn();

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("next/image", () => ({
  default: (props: React.ImgHTMLAttributes<HTMLImageElement>) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img {...props} alt={props.alt ?? ""} />
  ),
}));

vi.mock("next/link", () => ({
  default: ({
    children,
    href,
    ...rest
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("@/components/AuthProvider", () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock("@/components/encryption/EncryptionGate", () => ({
  useEncryptionGateStatus: () => mockUseEncryptionGate().status,
}));

vi.mock("@/components/CompletedTasksProvider", () => ({
  useCompletedTasks: () => ({ openSheet: vi.fn() }),
}));

vi.mock("@/lib/hooks/useProjects", () => ({
  useProjects: () => ({ data: [] }),
}));

vi.mock("@/components/ProjectActionsProvider", () => ({
  useProjectActions: () => ({
    openCreateProject: mockOpenCreateProject,
    openEditProject: mockOpenEditProject,
    openDeleteProject: mockOpenDeleteProject,
  }),
}));

vi.mock("@/lib/sync/conflict-copies", () => ({
  useConflictCopies: () => mockUseConflictCopies(),
}));

vi.mock("@/components/layout/OwnershipInspectorDialog", () => ({
  OwnershipInspectorDialog: (props: { open: boolean }) =>
    mockOwnershipInspector(props),
}));

vi.mock("@/components/ui/sidebar", () => ({
  SIDEBAR_COLLAPSE: { hideContent: "" },
  Sidebar: ({ children }: { children: React.ReactNode }) => (
    <aside>{children}</aside>
  ),
  SidebarContent: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  SidebarGroup: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  SidebarGroupContent: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  SidebarGroupLabel: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  SidebarMenu: ({ children }: { children: React.ReactNode }) => (
    <ul>{children}</ul>
  ),
  SidebarMenuAction: ({ children }: { children: React.ReactNode }) => (
    <button type="button">{children}</button>
  ),
  SidebarMenuButton: ({
    children,
    tooltip,
    asChild: _asChild,
    isActive: _isActive,
    ...rest
  }: React.ButtonHTMLAttributes<HTMLButtonElement> & {
    tooltip?: string;
    asChild?: boolean;
    isActive?: boolean;
  }) => (
    <button type="button" data-tooltip={tooltip} {...rest}>
      {children}
    </button>
  ),
  SidebarMenuItem: ({ children }: { children: React.ReactNode }) => (
    <li>{children}</li>
  ),
  SidebarHeader: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  SidebarFooter: ({ children }: { children: React.ReactNode }) => (
    <footer>{children}</footer>
  ),
  SidebarSeparator: () => <hr />,
  SidebarTrigger: () => <button type="button">Toggle</button>,
  useSidebar: () => mockUseSidebar(),
}));

function setNavigatorOnline(online: boolean) {
  Object.defineProperty(window.navigator, "onLine", {
    configurable: true,
    value: online,
  });
  onlineManager.setOnline(online);
  window.dispatchEvent(new Event(online ? "online" : "offline"));
}

function createTestQueryClient() {
  return new QueryClient({
    defaultOptions: {
      mutations: {
        networkMode: "online",
      },
    },
  });
}

describe("AppSidebar offline queue counter", () => {
  beforeEach(() => {
    setNavigatorOnline(true);
    mockUseAuth.mockReturnValue({ isGuestMode: false });
    mockUseEncryptionGate.mockReturnValue({ status: "unlocked" });
    mockUseSidebar.mockReturnValue({ isMobile: false, setOpenMobile: vi.fn() });
    mockOwnershipInspector.mockClear();
    mockOpenCreateProject.mockClear();
    mockOpenEditProject.mockClear();
    mockOpenDeleteProject.mockClear();
  });

  afterEach(() => {
    setNavigatorOnline(true);
  });

  it("shows Encrypted · Cloud-persisted for Registered accounts when online", () => {
    const queryClient = createTestQueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <AppSidebar onOpenSearch={vi.fn()} />
      </QueryClientProvider>,
    );

    const btn = screen.getByRole("button", {
      name: /Data & Ownership/i,
    });
    expect(btn).toHaveTextContent("Encrypted");
    expect(btn).toHaveAttribute("data-tooltip", "Encrypted · Cloud-persisted");
  });

  it("shows Offline · Local for Registered accounts when offline with zero queued mutations", () => {
    setNavigatorOnline(false);
    const queryClient = createTestQueryClient();

    render(
      <QueryClientProvider client={queryClient}>
        <AppSidebar onOpenSearch={vi.fn()} />
      </QueryClientProvider>,
    );

    const btn = screen.getByRole("button", {
      name: /Data & Ownership/i,
    });
    expect(btn).toHaveTextContent("Offline");
    expect(btn).not.toHaveTextContent("queued");
    expect(btn).toHaveAttribute("data-tooltip", "Offline · Local");
  });

  it("shows Offline · N queued reactively for Registered accounts when offline with pending mutations and returns to Encrypted when online", async () => {
    setNavigatorOnline(false);
    const queryClient = createTestQueryClient();

    function QueuedMutator() {
      const { mutate } = useMutation({
        mutationKey: ["createTask"],
        mutationFn: () => Promise.resolve("ok"),
      });
      return (
        <button type="button" onClick={() => mutate()}>
          Queue Mutation
        </button>
      );
    }

    render(
      <QueryClientProvider client={queryClient}>
        <QueuedMutator />
        <AppSidebar onOpenSearch={vi.fn()} />
      </QueryClientProvider>,
    );

    const queueBtn = screen.getByRole("button", { name: "Queue Mutation" });
    fireEvent.click(queueBtn);
    fireEvent.click(queueBtn);

    const btn = screen.getByRole("button", {
      name: /Data & Ownership/i,
    });

    await waitFor(() => {
      expect(btn).toHaveTextContent("Offline");
      expect(btn).toHaveTextContent("2 queued");
      expect(btn).toHaveAttribute("data-tooltip", "Offline · 2 queued");
    });

    act(() => {
      setNavigatorOnline(true);
    });

    await waitFor(() => {
      expect(btn).toHaveTextContent("Encrypted");
      expect(btn).toHaveAttribute(
        "data-tooltip",
        "Encrypted · Cloud-persisted",
      );
    });
  });

  it("shows Syncing · N queued while draining online and returns to Encrypted once drained", async () => {
    setNavigatorOnline(false);
    const queryClient = createTestQueryClient();
    const resolvers: Array<() => void> = [];

    function ControlledMutator() {
      const { mutate } = useMutation({
        mutationKey: ["createTask"],
        mutationFn: () =>
          new Promise<string>((resolve) => {
            resolvers.push(() => resolve("ok"));
          }),
      });
      return (
        <button type="button" onClick={() => mutate()}>
          Queue Controlled
        </button>
      );
    }

    render(
      <QueryClientProvider client={queryClient}>
        <ControlledMutator />
        <AppSidebar onOpenSearch={vi.fn()} />
      </QueryClientProvider>,
    );

    const queueBtn = screen.getByRole("button", { name: "Queue Controlled" });
    fireEvent.click(queueBtn);
    fireEvent.click(queueBtn);

    const btn = screen.getByRole("button", {
      name: /Data & Ownership/i,
    });

    await waitFor(() => {
      expect(btn).toHaveTextContent("Offline");
      expect(btn).toHaveTextContent("2 queued");
      expect(btn).toHaveAttribute("data-tooltip", "Offline · 2 queued");
    });

    act(() => {
      setNavigatorOnline(true);
    });

    await waitFor(() => {
      expect(btn).toHaveTextContent("Syncing");
      expect(btn).toHaveTextContent("2 queued");
      expect(btn).toHaveAttribute("data-tooltip", "Syncing · 2 queued");
    });

    await act(async () => {
      while (resolvers.length > 0) {
        resolvers.shift()?.();
      }
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(btn).toHaveTextContent("Encrypted");
      expect(btn).toHaveAttribute(
        "data-tooltip",
        "Encrypted · Cloud-persisted",
      );
    });
  });

  it("shows Offline · Local for Guests while offline even if mutations exist", () => {
    mockUseAuth.mockReturnValue({ isGuestMode: true });
    mockUseEncryptionGate.mockReturnValue({ status: "not-applicable" });
    setNavigatorOnline(false);
    const queryClient = createTestQueryClient();

    render(
      <QueryClientProvider client={queryClient}>
        <AppSidebar onOpenSearch={vi.fn()} />
      </QueryClientProvider>,
    );

    const btn = screen.getByRole("button", {
      name: /Data & Ownership/i,
    });
    expect(btn).toHaveTextContent("Offline");
    expect(btn).not.toHaveTextContent("queued");
    expect(btn).toHaveAttribute("data-tooltip", "Offline · Local");
  });

  it("defers opening OwnershipInspectorDialog until popstate after closing mobile sidebar", async () => {
    const setOpenMobile = vi.fn();
    mockUseSidebar.mockReturnValue({ isMobile: true, setOpenMobile });
    window.history.pushState({ modalId: 1 }, "");

    const queryClient = createTestQueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <AppSidebar onOpenSearch={vi.fn()} />
      </QueryClientProvider>,
    );

    const btn = screen.getByRole("button", { name: /Data & Ownership/i });
    fireEvent.click(btn);

    expect(setOpenMobile).toHaveBeenCalledWith(false);
    const lastCallBeforePop =
      mockOwnershipInspector.mock.calls[
        mockOwnershipInspector.mock.calls.length - 1
      ]?.[0];
    expect(lastCallBeforePop?.open).toBe(false);

    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });

    await waitFor(() => {
      const lastCallAfterPop =
        mockOwnershipInspector.mock.calls[
          mockOwnershipInspector.mock.calls.length - 1
        ]?.[0];
      expect(lastCallAfterPop?.open).toBe(true);
    });
  });

  it("renders conflict indicator in footer when conflicts exist and opens ConflictReviewDialog on click", async () => {
    const { useUiStore } = await import("@/lib/store/uiStore");
    useUiStore.getState().setConflictReviewOpen(false);
    mockUseConflictCopies.mockReturnValue([{ key: "task:t-1" }]);

    const queryClient = createTestQueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <AppSidebar onOpenSearch={vi.fn()} />
      </QueryClientProvider>,
    );

    const conflictBtn = screen.getByRole("button", {
      name: /Review 1 conflict/i,
    });
    expect(conflictBtn).toHaveTextContent("1 conflict");

    fireEvent.click(conflictBtn);
    expect(useUiStore.getState().isConflictReviewOpen).toBe(true);
    mockUseConflictCopies.mockReturnValue([]);
  });

  it("closes mobile sidebar and defers opening CreateProjectDialog until popstate", async () => {
    const setOpenMobile = vi.fn();
    mockUseSidebar.mockReturnValue({ isMobile: true, setOpenMobile });
    window.history.pushState({ modalId: 1 }, "");

    const queryClient = createTestQueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <AppSidebar onOpenSearch={vi.fn()} />
      </QueryClientProvider>,
    );

    const addProjectBtn = screen.getByRole("button", { name: "Add Project" });
    fireEvent.click(addProjectBtn);

    expect(setOpenMobile).toHaveBeenCalledWith(false);
    expect(mockOpenCreateProject).not.toHaveBeenCalled();

    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });

    await waitFor(() => {
      expect(mockOpenCreateProject).toHaveBeenCalledTimes(1);
    });
  });

  it("closes mobile sidebar before opening ArchivedProjectsDialog", async () => {
    const { useUiStore } = await import("@/lib/store/uiStore");
    useUiStore.getState().setArchivedProjectsOpen(false);
    const setOpenMobile = vi.fn();
    mockUseSidebar.mockReturnValue({ isMobile: true, setOpenMobile });
    window.history.replaceState(null, "");

    const queryClient = createTestQueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <AppSidebar onOpenSearch={vi.fn()} />
      </QueryClientProvider>,
    );

    const archivedBtn = screen.getByRole("button", {
      name: /Archived Projects/i,
    });
    fireEvent.click(archivedBtn);

    expect(setOpenMobile).toHaveBeenCalledWith(false);
    expect(useUiStore.getState().isArchivedProjectsOpen).toBe(true);
    useUiStore.getState().setArchivedProjectsOpen(false);
  });
});

describe("AppSidebar Notes navigation", () => {
  beforeEach(() => {
    setNavigatorOnline(true);
    mockUseAuth.mockReturnValue({ isGuestMode: false });
    mockUseEncryptionGate.mockReturnValue({ status: "unlocked" });
    mockUseSidebar.mockReturnValue({ isMobile: false, setOpenMobile: vi.fn() });
  });

  it("renders Notes before Stats on desktop with sequential shortcuts 1-7", () => {
    const queryClient = createTestQueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <AppSidebar onOpenSearch={vi.fn()} />
      </QueryClientProvider>,
    );

    const expected: Array<[string, string, string]> = [
      ["All Tasks", "/?project=all", "1"],
      ["Habits", "/habits", "2"],
      ["Calendar", "/calendar", "3"],
      ["Notes", "/notes", "4"],
      ["Stats", "/stats", "5"],
      ["Focus", "/focus", "6"],
      ["Settings", "/settings", "7"],
    ];

    for (const [label, href, shortcut] of expected) {
      const link = screen.getByRole("link", { name: new RegExp(label, "i") });
      expect(link).toHaveAttribute("href", href);
      expect(link).toHaveAttribute("aria-keyshortcuts", shortcut);
    }

    const notesLink = screen.getByRole("link", { name: /Notes/i });
    const statsLink = screen.getByRole("link", { name: /Stats/i });
    expect(
      notesLink.compareDocumentPosition(statsLink) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("keeps Notes visible in the mobile drawer filter while hiding Habits, Stats, and Calendar", () => {
    mockUseSidebar.mockReturnValue({ isMobile: true, setOpenMobile: vi.fn() });
    const queryClient = createTestQueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <AppSidebar onOpenSearch={vi.fn()} />
      </QueryClientProvider>,
    );

    expect(screen.getByRole("link", { name: /Notes/i })).toHaveAttribute(
      "href",
      "/notes",
    );
    expect(
      screen.getByRole("link", { name: /All Tasks/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Focus/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Settings/i })).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /Habits/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /Stats/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /Calendar/i }),
    ).not.toBeInTheDocument();
  });
});
