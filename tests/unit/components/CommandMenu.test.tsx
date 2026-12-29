import {
  act,
  render,
  screen,
  fireEvent,
  waitFor,
} from "@testing-library/react";
import { Command, CommandItem, CommandList } from "@/components/ui/command";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { format } from "date-fns";
import { CommandMenu } from "@/components/command-menu";
import { dailyNotePath } from "@/lib/vault/paths";

const mockRouterPush = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockRouterPush }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

const mockListFiles = vi.fn();
const mockReadFile = vi.fn();
const mockWriteFile = vi.fn();
const mockNotifyVaultChanged = vi.fn();
const mockUseOptionalVault = vi.fn();
vi.mock("@/lib/vault/provider", () => ({
  useOptionalVault: () => mockUseOptionalVault(),
}));

const mockNotifyError = vi.fn();
const mockNotifySuccess = vi.fn();
vi.mock("@/lib/notify", () => ({
  notify: {
    success: (...args: unknown[]) => mockNotifySuccess(...args),
    error: (...args: unknown[]) => mockNotifyError(...args),
  },
}));

vi.mock("@/lib/hooks/useTaskMutations", () => ({
  useCreateTask: () => ({ mutate: vi.fn() }),
  useCreateTasks: () => ({ mutate: vi.fn() }),
  useToggleTask: () => ({ mutate: vi.fn() }),
  useUpdateTask: () => ({ mutate: vi.fn() }),
  useDeleteTask: () => ({ mutate: vi.fn() }),
}));

vi.mock("@/lib/hooks/useProjects", () => ({
  useProjects: () => ({ data: [] }),
}));

vi.mock("@/lib/hooks/useLabels", () => ({
  useLabels: () => ({ data: [] }),
  useAttachTaskLabels: () => ({ mutate: vi.fn() }),
}));

vi.mock("@/lib/hooks/useTasks", () => ({
  useTasks: () => ({ data: [] }),
}));

vi.mock("@/lib/hooks/useHabits", () => ({
  useHabits: () => ({ data: [] }),
}));

vi.mock("@/lib/hooks/useCalendarEventsList", () => ({
  useCalendarEventsList: () => [],
}));

vi.mock("@/lib/hooks/useCalendarEventMutations", () => ({
  useCreateCalendarEvent: () => ({ mutate: vi.fn() }),
}));

vi.mock("@/lib/hooks/useHabitMutations", () => ({
  useCreateHabit: () => ({ mutate: vi.fn() }),
}));

vi.mock("@/lib/hooks/useAddMeetKagelin", () => ({
  useAddMeetKagelin: () => ({ addAndOpen: vi.fn() }),
}));

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useMutation: () => ({ mutate: vi.fn(), mutateAsync: vi.fn() }),
}));

vi.mock("@/components/AuthProvider", () => ({
  useAuth: () => ({
    user: { id: "user-1" },
    signOut: vi.fn(),
    isGuestMode: false,
  }),
}));

vi.mock("@/components/TaskActionsProvider", () => ({
  useTaskActions: () => ({ openAddTask: vi.fn() }),
}));

vi.mock("@/components/ProjectActionsProvider", () => ({
  useProjectActions: () => ({ openCreateProject: vi.fn() }),
}));

vi.mock("@/components/habits/HabitActionsProvider", () => ({
  useHabitActions: () => ({ openAddHabit: vi.fn(), openEditHabit: vi.fn() }),
}));

vi.mock("@/components/CompletedTasksProvider", () => ({
  useCompletedTasks: () => ({ openSheet: vi.fn() }),
}));

vi.mock("@/components/ui/sidebar", () => ({
  useSidebar: () => ({ toggleSidebar: vi.fn() }),
}));

vi.mock("@/lib/calendar/store", () => ({
  useCalendarStore: () => ({ openCreateEvent: vi.fn(), setDate: vi.fn() }),
}));

// Mock ResizeObserver and scrollIntoView for cmdk
global.ResizeObserver = class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
};
window.HTMLElement.prototype.scrollIntoView = function () {};
window.HTMLElement.prototype.releasePointerCapture = function () {};
window.HTMLElement.prototype.hasPointerCapture = function () {
  return false;
};

describe("Command Menu Styles", () => {
  it("TC-CMD-01: CommandItem should have correct selection classes for Light Mode", () => {
    render(
      <Command>
        <CommandList>
          <CommandItem data-selected="true" data-testid="cmd-item">
            Test Item
          </CommandItem>
        </CommandList>
      </Command>,
    );

    const item = screen.getByTestId("cmd-item");
    const className = item.className;
    console.log("Light Mode ClassName:", className);

    // Check for Calm Matte Selection
    expect(className).toContain("data-[selected=true]:bg-accent");
    expect(className).toContain("data-[selected=true]:text-foreground");
    expect(className).not.toContain("data-[selected=true]:bg-brand");
    expect(className).not.toContain(
      "data-[selected=true]:text-brand-foreground",
    );
  });

  it("TC-CMD-02: CommandItem should have correct selection classes for Dark Mode", () => {
    render(
      <Command>
        <CommandList>
          <CommandItem data-selected="true" data-testid="cmd-item">
            Test Item
          </CommandItem>
        </CommandList>
      </Command>,
    );

    const item = screen.getByTestId("cmd-item");
    const className = item.className;
    console.log("Dark Mode ClassName:", className);

    // Check for Calm Matte Selection (consistent across modes)
    expect(className).toContain("data-[selected=true]:bg-accent");
    expect(className).toContain("data-[selected=true]:text-foreground");
    expect(className).not.toContain("data-[selected=true]:bg-brand");
    expect(className).not.toContain(
      "data-[selected=true]:text-brand-foreground",
    );
  });

  it("TC-CMD-05: CommandItem should NOT use text-primary-foreground in Dark Mode selection (Low Contrast)", () => {
    render(
      <Command>
        <CommandList>
          <CommandItem data-selected="true" data-testid="cmd-item">
            Test Item
          </CommandItem>
        </CommandList>
      </Command>,
    );

    const item = screen.getByTestId("cmd-item");
    const className = item.className;

    // We explicitly want to ensure we ARE NOT using this class in dark mode
    // The current implementation likely DOES include this, so this test might fail initially (or pass if I invert logic, but for TDD 'RED' state, let's assert what we WANT)

    // Current Bad State: Uses dark:data-[selected=true]:!text-primary-foreground
    // We Want: NOT to use it.

    // However, for typical TDD, we often write the "Positive" test first.
    // Let's assert that it DOES NOT contain the bad class mapping.
    expect(className).not.toContain(
      "dark:data-[selected=true]:!text-primary-foreground",
    );
  });

  it("TC-CMD-06: CommandItem SHOULD use high-contrast text in Dark Mode selection", () => {
    render(
      <Command>
        <CommandList>
          <CommandItem data-selected="true" data-testid="cmd-item">
            Test Item
          </CommandItem>
        </CommandList>
      </Command>,
    );

    const item = screen.getByTestId("cmd-item");
    const className = item.className;

    // We expect foreground text for legibility on calm matte accent background
    expect(className).toContain("data-[selected=true]:text-foreground");
    expect(className).not.toContain(
      "data-[selected=true]:text-brand-foreground",
    );
  });
});

describe("CommandMenu Notes commands", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.history.replaceState(null, "");
    mockListFiles.mockResolvedValue([]);
    mockReadFile.mockResolvedValue(null);
    mockWriteFile.mockImplementation(async (path: string) => ({
      path,
      kind: "note",
      version: "v1",
      updatedAt: "2026-12-28T00:00:00.000Z",
      size: 0,
    }));
    mockUseOptionalVault.mockReturnValue({
      status: "ready",
      vaultRevision: 0,
      notifyVaultChanged: mockNotifyVaultChanged,
      adapter: {
        capabilities: { userOwnedDisk: false, cloudSynced: false },
        listFiles: mockListFiles,
        readFile: mockReadFile,
        writeFile: mockWriteFile,
      },
    });
  });

  it("navigates to /notes when selecting Go to Notes", async () => {
    const onOpenChange = vi.fn();
    render(<CommandMenu open={true} onOpenChange={onOpenChange} />);

    const item = screen.getByText("Go to Notes").closest("[cmdk-item]")!;
    expect(item).toHaveTextContent("7");
    fireEvent.click(item);
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });

    expect(onOpenChange).toHaveBeenCalledWith(false);
    await waitFor(() => {
      expect(mockRouterPush).toHaveBeenCalledWith("/notes");
    });
  });

  it("navigates to today's daily note path when selecting Open Today's Daily Note", async () => {
    const onOpenChange = vi.fn();
    render(<CommandMenu open={true} onOpenChange={onOpenChange} />);

    const item = screen
      .getByText("Open Today's Daily Note")
      .closest("[cmdk-item]")!;
    fireEvent.click(item);
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });

    const expectedPath = dailyNotePath(format(new Date(), "yyyy-MM-dd"));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    await waitFor(() => {
      expect(mockRouterPush).toHaveBeenCalledWith(
        `/notes?path=${encodeURIComponent(expectedPath)}`,
      );
    });
  });

  it("opens an unsaved standalone note draft without writing a file when selecting New Note", async () => {
    const onOpenChange = vi.fn();
    render(<CommandMenu open={true} onOpenChange={onOpenChange} />);

    const item = screen.getByText("New Note").closest("[cmdk-item]")!;
    fireEvent.click(item);
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });

    expect(onOpenChange).toHaveBeenCalledWith(false);
    await waitFor(() => {
      expect(mockWriteFile).not.toHaveBeenCalled();
      expect(mockRouterPush).toHaveBeenCalledWith("/notes?new=1");
    });
  });

  it("shows an error toast when creating a note while local vault storage is unavailable", async () => {
    mockUseOptionalVault.mockReturnValue({
      status: "unavailable",
      adapter: null,
    });
    render(<CommandMenu open={true} onOpenChange={vi.fn()} />);

    const item = screen.getByText("New Note").closest("[cmdk-item]")!;
    fireEvent.click(item);
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });

    expect(mockWriteFile).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(mockNotifyError).toHaveBeenCalledWith(
        "Local note storage is unavailable",
      );
    });
  });

  it("filters notes with n: prefix, hides fallback task create, and opens selected note", async () => {
    mockListFiles.mockResolvedValue([
      {
        path: "Notes/project-alpha.md",
        kind: "note",
        version: "v1",
        sizeBytes: 42,
        updatedAt: "2026-12-28T10:00:00.000Z",
      },
      {
        path: "Journal/2026/2026-12-28.md",
        kind: "note",
        version: "v1",
        sizeBytes: 12,
        updatedAt: "2026-12-28T09:00:00.000Z",
      },
    ]);
    const onOpenChange = vi.fn();
    render(<CommandMenu open={true} onOpenChange={onOpenChange} />);

    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: "n: alpha" } });

    await waitFor(() => {
      expect(screen.getByText("project-alpha")).toBeInTheDocument();
    });
    expect(screen.queryByText(/Create task:/)).not.toBeInTheDocument();

    const item = screen.getByText("project-alpha").closest("[cmdk-item]")!;
    fireEvent.click(item);
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });

    expect(onOpenChange).toHaveBeenCalledWith(false);
    await waitFor(() => {
      expect(mockRouterPush).toHaveBeenCalledWith(
        `/notes?path=${encodeURIComponent("Notes/project-alpha.md")}`,
      );
    });
  });

  it("creates a standalone note immediately on >n <title> without navigating away", async () => {
    const onOpenChange = vi.fn();
    render(<CommandMenu open={true} onOpenChange={onOpenChange} />);

    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: ">n Meeting Notes" } });

    const item = screen.getByText("Create note:").closest("[cmdk-item]")!;
    fireEvent.click(item);

    await waitFor(() => {
      expect(mockWriteFile).toHaveBeenCalledWith(
        "Notes/meeting-notes.md",
        expect.stringContaining("title: Meeting Notes"),
        { ifNoneMatch: true },
      );
    });
    expect(mockNotifySuccess).toHaveBeenCalledWith("Note created");
    expect(mockNotifyVaultChanged).toHaveBeenCalledTimes(1);
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(mockRouterPush).not.toHaveBeenCalled();
  });

  it("matches n: search with spaces against frontmatter human title and refreshes on vaultRevision", async () => {
    mockListFiles.mockResolvedValue([
      {
        path: "Notes/browser-check-note.md",
        kind: "note",
        version: "v1",
        sizeBytes: 64,
        updatedAt: "2026-12-28T10:00:00.000Z",
      },
    ]);
    mockReadFile.mockResolvedValue({
      meta: {
        path: "Notes/browser-check-note.md",
        kind: "note",
        version: "v1",
        sizeBytes: 64,
        updatedAt: "2026-12-28T10:00:00.000Z",
      },
      content: "---\nid: note-1\ntitle: Browser Check Note\n---\n",
    });

    const onOpenChange = vi.fn();
    const { rerender } = render(
      <CommandMenu open={true} onOpenChange={onOpenChange} />,
    );

    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: "n: Browser Check" } });

    await waitFor(() => {
      expect(screen.getByText("Browser Check Note")).toBeInTheDocument();
    });

    // Also still matches hyphenated slug query
    fireEvent.change(input, { target: { value: "n: browser-check" } });
    await waitFor(() => {
      expect(screen.getByText("Browser Check Note")).toBeInTheDocument();
    });

    // Refreshes listFiles when vaultRevision increments while menu stays open
    const callsBefore = mockListFiles.mock.calls.length;
    mockUseOptionalVault.mockReturnValue({
      status: "ready",
      vaultRevision: 1,
      notifyVaultChanged: mockNotifyVaultChanged,
      adapter: {
        capabilities: { userOwnedDisk: false, cloudSynced: false },
        listFiles: mockListFiles,
        readFile: mockReadFile,
        writeFile: mockWriteFile,
      },
    });
    rerender(<CommandMenu open={true} onOpenChange={onOpenChange} />);

    await waitFor(() => {
      expect(mockListFiles.mock.calls.length).toBeGreaterThan(callsBefore);
    });
  });

  it("opens deferred /notes?new=1 draft when submitting empty >n", async () => {
    const onOpenChange = vi.fn();
    render(<CommandMenu open={true} onOpenChange={onOpenChange} />);

    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: ">n " } });

    const item = screen.getByText("Create note:").closest("[cmdk-item]")!;
    fireEvent.click(item);
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });

    expect(mockWriteFile).not.toHaveBeenCalled();
    expect(onOpenChange).toHaveBeenCalledWith(false);
    await waitFor(() => {
      expect(mockRouterPush).toHaveBeenCalledWith("/notes?new=1");
    });
  });
});
