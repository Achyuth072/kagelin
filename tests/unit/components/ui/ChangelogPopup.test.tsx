import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, beforeEach, vi } from "vitest";
import React from "react";
import {
  ChangelogPopup,
  resolveChangelogAction,
} from "@/components/ui/ChangelogPopup";

const mockPush = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
}));

vi.mock("@/lib/changelog-cache", () => ({
  SECTION_ORDER: ["Added", "Improved", "Fixed"],
  isNewerThan: () => false,
  useChangelogEntries: () => ({
    loading: false,
    entries: [
      {
        version: "1.60.0-preview.8",
        date: "2026-12-19",
        channel: "preview",
        sections: {
          Added: [
            "Add habit NLP parser, inline chips, and >h quick capture",
            "Add focus timer habit binding and 1-tap closure",
          ],
          Fixed: [
            "Gate connected calendar providers fetch by oauthCalendarEnabled",
            "Unrelated internal refactor",
          ],
        },
      },
    ],
  }),
}));

vi.mock("@/components/ui/responsive-dialog", () => ({
  ResponsiveDialog: ({
    open,
    children,
  }: {
    open: boolean;
    children: React.ReactNode;
  }) => (open ? <div role="dialog">{children}</div> : null),
  ResponsiveDialogContent: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  ResponsiveDialogHeader: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  ResponsiveDialogTitle: ({ children }: { children: React.ReactNode }) => (
    <h2>{children}</h2>
  ),
  ResponsiveDialogDescription: ({
    children,
  }: {
    children: React.ReactNode;
  }) => <p>{children}</p>,
}));

describe("resolveChangelogAction", () => {
  it("maps known feature keywords to their routes with specific precedence", () => {
    expect(
      resolveChangelogAction("Add focus timer habit binding"),
    ).toMatchObject({ href: "/focus", destination: "Focus" });
    expect(
      resolveChangelogAction("Add virtual habit calendar blocks"),
    ).toMatchObject({ href: "/calendar", destination: "Calendar" });
    expect(resolveChangelogAction("Add habit NLP parser and >h")).toMatchObject(
      { href: "/habits", destination: "Habits" },
    );
    expect(
      resolveChangelogAction("Add local-first notes and daily note editor"),
    ).toMatchObject({ href: "/notes", destination: "Notes" });
    expect(
      resolveChangelogAction("Quick capture with >n and search with n:"),
    ).toMatchObject({ href: "/notes", destination: "Notes" });
    expect(
      resolveChangelogAction("Review offline sync conflicts"),
    ).toMatchObject({ href: "/settings", destination: "Settings" });
    expect(resolveChangelogAction("Upgrade DayCutDialog ritual")).toMatchObject(
      { href: "/", destination: "Tasks" },
    );
    expect(resolveChangelogAction("Unrelated internal refactor")).toBeNull();
  });
});

describe("ChangelogPopup", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders quiet inline destination links for Added/Improved only and closes the dialog before navigating", () => {
    const events: string[] = [];
    const onOpenChange = vi.fn((open: boolean) => {
      events.push(`open:${open}`);
    });
    mockPush.mockImplementation((href: string) => {
      events.push(`push:${href}`);
    });

    render(<ChangelogPopup open={true} onOpenChange={onOpenChange} />);

    const openHabits = screen.getByRole("button", {
      name: "Open Habits",
    });
    const openFocus = screen.getByRole("button", {
      name: "Open Focus",
    });
    expect(openHabits).toBeInTheDocument();
    expect(openHabits).toHaveTextContent("Habits");
    expect(openFocus).toBeInTheDocument();
    expect(openFocus).toHaveTextContent("Focus");
    expect(
      screen.queryByRole("button", { name: "Open Calendar" }),
    ).not.toBeInTheDocument();

    fireEvent.click(openHabits);
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(mockPush).toHaveBeenCalledWith("/habits");
    expect(events).toEqual(["open:false", "push:/habits"]);
  });
});
