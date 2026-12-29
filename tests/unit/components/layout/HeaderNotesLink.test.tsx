import { fireEvent, render, screen } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { Header } from "@/components/layout/Header";

const mockRouterPush = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockRouterPush }),
  usePathname: () => "/",
}));

vi.mock("next/link", () => ({
  default: ({
    children,
    href,
    prefetch: _prefetch,
    ...rest
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & {
    href: string;
    prefetch?: boolean;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("@/components/ui/sidebar", () => ({
  SidebarTrigger: () => <button type="button">Toggle</button>,
}));

vi.mock("@/components/ui/SyncIndicator", () => ({
  SyncIndicator: () => <div data-testid="sync-indicator" />,
}));

vi.mock("@/components/CompletedTasksProvider", () => ({
  useCompletedTasks: () => ({ openSheet: vi.fn() }),
}));

vi.mock("@/lib/hooks/useActiveTask", () => ({
  useActiveTask: () => ({ data: null }),
}));

vi.mock("@/lib/hooks/useHabits", () => ({
  useHabit: () => ({ data: null }),
}));

vi.mock("@/lib/hooks/useHaptic", () => ({
  useHaptic: () => ({ trigger: vi.fn() }),
}));

vi.mock("@/lib/hooks/useShortcutTips", () => ({
  useShortcutTips: () => ({ recordMouseAction: vi.fn() }),
}));

vi.mock("@/lib/changelog-cache", () => ({
  prefetchChangelog: vi.fn(),
  isNewerThan: () => false,
  fetchLatestVersion: vi.fn().mockResolvedValue(null),
  RELEASE_CHANNEL: "stable",
}));

describe("Header mobile overflow menu Notes link", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("exposes a Notes link to /notes in the mobile overflow menu", async () => {
    render(<Header setCommandOpen={vi.fn()} />);

    const trigger = screen.getByRole("button", { name: /More options/i });
    fireEvent.pointerDown(trigger, { button: 0, pointerType: "mouse" });

    const notesItem = await screen.findByRole("menuitem", { name: /Notes/i });
    expect(notesItem).toBeInTheDocument();
    expect(notesItem).toHaveAttribute("href", "/notes");
  });
});
