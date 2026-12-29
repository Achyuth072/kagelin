import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, beforeEach, vi } from "vitest";
import React from "react";
import { MobileNav } from "@/components/layout/MobileNav";

const mockUsePathname = vi.fn(() => "/");
const mockPush = vi.fn();
const mockOpenAddTask = vi.fn();
const mockOpenAddHabit = vi.fn();
const mockOpenCreateEvent = vi.fn();
const mockCreateStandaloneNote = vi.fn();
const mockNotifyError = vi.fn();
const mockVaultAdapter = { kind: "opfs" };
const mockUseOptionalVault = vi.fn(() => ({
  adapter: mockVaultAdapter,
  status: "ready",
}));

vi.mock("next/navigation", () => ({
  usePathname: () => mockUsePathname(),
  useRouter: () => ({ push: mockPush }),
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    prefetch: _prefetch,
    children,
    ...props
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & {
    href: string;
    prefetch?: boolean;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock("@/components/TaskActionsProvider", () => ({
  useTaskActions: () => ({ openAddTask: mockOpenAddTask }),
}));

vi.mock("@/components/habits/HabitActionsProvider", () => ({
  useHabitActions: () => ({ openAddHabit: mockOpenAddHabit }),
}));

vi.mock("@/lib/calendar/store", () => ({
  useCalendarStore: () => ({ openCreateEvent: mockOpenCreateEvent }),
}));

vi.mock("@/lib/hooks/useHaptic", () => ({
  useHaptic: () => ({ trigger: vi.fn(), isPhone: false }),
}));

vi.mock("@/lib/vault/provider", () => ({
  useOptionalVault: () => mockUseOptionalVault(),
}));

vi.mock("@/lib/vault/standalone", () => ({
  createStandaloneNote: (...args: unknown[]) =>
    mockCreateStandaloneNote(...args),
}));

vi.mock("@/lib/notify", () => ({
  notify: {
    error: (...args: unknown[]) => mockNotifyError(...args),
  },
}));

describe("MobileNav", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUsePathname.mockReturnValue("/");
    mockUseOptionalVault.mockReturnValue({
      adapter: mockVaultAdapter,
      status: "ready",
    });
    mockCreateStandaloneNote.mockResolvedValue({
      meta: { path: "notes/2026-12-28-untitled.md" },
    });
  });

  it("renders 4 core tabs and a centered contextual add action", () => {
    render(<MobileNav />);

    const expected = [
      { label: "Tasks", path: "/" },
      { label: "Habits", path: "/habits" },
      { label: "Calendar", path: "/calendar" },
      { label: "Stats", path: "/stats" },
    ];

    for (const item of expected) {
      const link = screen.getByRole("link", { name: item.label });
      expect(link).toBeInTheDocument();
      expect(link).toHaveAttribute("href", item.path);
    }

    expect(screen.getAllByRole("link")).toHaveLength(4);
    expect(screen.getByTestId("mobile-add-action")).toHaveAttribute(
      "aria-label",
      "New task",
    );
  });

  it("triggers the route-appropriate create action on tap", async () => {
    mockUsePathname.mockReturnValue("/");
    const { rerender } = render(<MobileNav />);
    fireEvent.click(screen.getByTestId("mobile-add-action"));
    expect(mockOpenAddTask).toHaveBeenCalledTimes(1);

    mockUsePathname.mockReturnValue("/habits");
    rerender(<MobileNav />);
    expect(screen.getByTestId("mobile-add-action")).toHaveAttribute(
      "aria-label",
      "New habit",
    );
    fireEvent.click(screen.getByTestId("mobile-add-action"));
    expect(mockOpenAddHabit).toHaveBeenCalledTimes(1);

    mockUsePathname.mockReturnValue("/calendar");
    rerender(<MobileNav />);
    expect(screen.getByTestId("mobile-add-action")).toHaveAttribute(
      "aria-label",
      "New event",
    );
    fireEvent.click(screen.getByTestId("mobile-add-action"));
    expect(mockOpenCreateEvent).toHaveBeenCalledTimes(1);

    mockUsePathname.mockReturnValue("/notes");
    rerender(<MobileNav />);
    expect(screen.getByTestId("mobile-add-action")).toHaveAttribute(
      "aria-label",
      "New note",
    );
    fireEvent.click(screen.getByTestId("mobile-add-action"));
    await waitFor(() => {
      expect(mockCreateStandaloneNote).not.toHaveBeenCalled();
      expect(mockPush).toHaveBeenCalledWith("/notes?new=1");
    });

    mockUsePathname.mockReturnValue("/stats");
    rerender(<MobileNav />);
    const statsAddButton = screen.getByTestId("mobile-add-action");
    expect(statsAddButton).toHaveAttribute("aria-label", "Quick add");
    expect(statsAddButton).toHaveAttribute("aria-expanded", "false");

    // Clicking on /stats opens the quick-picker instead of silently creating a task
    fireEvent.click(statsAddButton);
    expect(mockOpenAddTask).toHaveBeenCalledTimes(1);
    expect(statsAddButton).toHaveAttribute("aria-expanded", "true");

    const taskOption = screen.getByRole("button", { name: "New task" });
    const habitOption = screen.getByRole("button", { name: "New habit" });
    const eventOption = screen.getByRole("button", { name: "New event" });
    const noteOption = screen.getByRole("button", { name: "New note" });
    expect(taskOption.className).toContain("min-h-11");
    expect(habitOption.className).toContain("min-h-11");
    expect(eventOption.className).toContain("min-h-11");
    expect(noteOption.className).toContain("min-h-11");

    fireEvent.click(habitOption);
    expect(mockOpenAddHabit).toHaveBeenCalledTimes(2);
    expect(statsAddButton).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(statsAddButton);
    fireEvent.click(screen.getByRole("button", { name: "New event" }));
    expect(mockOpenCreateEvent).toHaveBeenCalledTimes(2);

    fireEvent.click(statsAddButton);
    fireEvent.click(screen.getByRole("button", { name: "New note" }));
    await waitFor(() => {
      expect(mockCreateStandaloneNote).not.toHaveBeenCalled();
      expect(mockPush).toHaveBeenCalledTimes(2);
      expect(mockPush).toHaveBeenLastCalledWith("/notes?new=1");
    });

    fireEvent.click(statsAddButton);
    fireEvent.click(screen.getByRole("button", { name: "New task" }));
    expect(mockOpenAddTask).toHaveBeenCalledTimes(2);
  });

  it("meets iOS/Android touch-target, accessibility, and non-color active indicator standards", () => {
    mockUsePathname.mockReturnValue("/habits");
    render(<MobileNav />);

    const nav = screen.getByRole("navigation", { name: "Primary navigation" });
    expect(nav).toBeInTheDocument();

    const addButton = screen.getByTestId("mobile-add-action");
    expect(addButton.className).toContain("h-11");
    expect(addButton.className).toContain("w-11");
    expect(addButton.className).toContain("touch-manipulation");
    expect(addButton.className).toContain("select-none");

    const activeLink = screen.getByRole("link", { name: "Habits" });
    const inactiveLink = screen.getByRole("link", { name: "Tasks" });

    expect(activeLink).toHaveAttribute("aria-current", "page");
    expect(activeLink.className).toContain("touch-manipulation");
    expect(activeLink.className).toContain("select-none");
    expect(screen.getByText("Habits").className).toContain("font-semibold");
    expect(screen.getByText("Tasks").className).toContain("font-medium");
    expect(inactiveLink).not.toHaveAttribute("aria-current");
  });
});
