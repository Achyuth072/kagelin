import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import React from "react";
import { AppMigrationDialog } from "@/components/settings/AppMigrationDialog";

vi.mock("@/lib/hooks/useHaptic", () => ({
  useHaptic: () => ({ trigger: vi.fn() }),
}));

vi.mock("@/lib/hooks/useMediaQuery", () => ({
  useMediaQuery: vi.fn(() => true),
}));

vi.mock("@/lib/hooks/useBackNavigation", () => ({
  useBackNavigation: vi.fn(),
}));

let mockIsGuestMode = false;

vi.mock("@/components/AuthProvider", () => ({
  useAuth: () => ({ isGuestMode: mockIsGuestMode, user: { id: "test-user" } }),
}));

let mockIcsImporting = false;

vi.mock("@/lib/hooks/useIcsImport", () => ({
  useIcsImport: () => ({
    parseFile: vi.fn(),
    confirmImport: vi.fn(),
    cancelImport: vi.fn(),
    parsedEvents: [],
    fileName: null,
    isParsing: false,
    progress: null,
    isImporting: mockIcsImporting,
  }),
}));

vi.mock("@/lib/hooks/useTodoistImport", () => ({
  useTodoistImport: () => ({
    preview: null,
    fileName: null,
    isImporting: false,
    parseFile: vi.fn(),
    confirmImport: vi.fn(),
    cancelImport: vi.fn(),
  }),
}));

vi.mock("@/lib/hooks/useUhabitsImport", () => ({
  useUhabitsImport: () => ({
    parseDatabase: vi.fn(),
    isImporting: false,
  }),
}));

vi.mock("@/lib/hooks/useGoogleTasksImport", () => ({
  useGoogleTasksImport: () => ({
    prepareOAuthImport: vi.fn(),
    prepareTakeoutImport: vi.fn(),
    commitImport: vi.fn(),
    cancelImport: vi.fn(),
    preview: null,
    state: "idle",
    isImporting: false,
  }),
}));

const mockPrepareMicrosoftOAuthImport = vi.fn();
const mockPrepareMicrosoftFileImport = vi.fn();

vi.mock("@/lib/hooks/useMicrosoftTasksImport", () => ({
  useMicrosoftTasksImport: () => ({
    prepareOAuthImport: mockPrepareMicrosoftOAuthImport,
    prepareFileImport: mockPrepareMicrosoftFileImport,
    commitImport: vi.fn(),
    cancelImport: vi.fn(),
    preview: null,
    state: "idle",
    isImporting: false,
  }),
}));

vi.mock("@/lib/hooks/useTickTickImport", () => ({
  useTickTickImport: () => ({
    prepareImport: vi.fn(),
    commitImport: vi.fn(),
    cancelImport: vi.fn(),
    preview: null,
    state: "idle",
    isImporting: false,
    error: null,
  }),
}));

describe("AppMigrationDialog File Import Keyboard Accessibility", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIcsImporting = false;
    mockIsGuestMode = false;
  });

  it("renders import cards with role=button, tabIndex=0, aria-labels and triggers on Enter and Space", () => {
    render(<AppMigrationDialog open={true} onOpenChange={vi.fn()} />);

    const icsCard = screen.getByRole("button", {
      name: /import ics calendar file/i,
    });
    const loopCard = screen.getByRole("button", {
      name: /import loop habit tracker/i,
    });
    const todoistCard = screen.getByRole("button", {
      name: /import todoist tasks/i,
    });

    expect(icsCard).toHaveAttribute("tabindex", "0");
    expect(loopCard).toHaveAttribute("tabindex", "0");
    expect(todoistCard).toHaveAttribute("tabindex", "0");

    // Check keyboard trigger for ICS card
    const icsInput = screen.getByLabelText(/upload icalendar ics file/i);
    const icsSpy = vi.spyOn(icsInput, "click");

    fireEvent.keyDown(icsCard, { key: "Enter" });
    expect(icsSpy).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(icsCard, { key: " " });
    expect(icsSpy).toHaveBeenCalledTimes(2);

    icsSpy.mockRestore();

    // Check keyboard trigger for Loop card
    const loopInput = screen.getByLabelText(
      /upload loop habit tracker database/i,
    );
    const loopSpy = vi.spyOn(loopInput, "click");

    fireEvent.keyDown(loopCard, { key: "Enter" });
    expect(loopSpy).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(loopCard, { key: " " });
    expect(loopSpy).toHaveBeenCalledTimes(2);

    loopSpy.mockRestore();

    // Check keyboard trigger for Todoist card
    const todoistInput = screen.getByLabelText(/upload todoist csv or zip/i);
    const todoistSpy = vi.spyOn(todoistInput, "click");

    fireEvent.keyDown(todoistCard, { key: "Enter" });
    expect(todoistSpy).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(todoistCard, { key: " " });
    expect(todoistSpy).toHaveBeenCalledTimes(2);

    todoistSpy.mockRestore();
  });

  it("disables import cards and ignores clicks/keys when import is in progress", () => {
    mockIcsImporting = true;
    render(<AppMigrationDialog open={true} onOpenChange={vi.fn()} />);

    const icsCard = screen.getByRole("button", {
      name: /import ics calendar file/i,
    });
    expect(icsCard).toHaveAttribute("aria-disabled", "true");
    expect(icsCard).toHaveAttribute("tabindex", "-1");

    const icsInput = screen.getByLabelText(/upload icalendar ics file/i);
    const clickSpy = vi.spyOn(icsInput, "click");

    fireEvent.click(icsCard);
    fireEvent.keyDown(icsCard, { key: "Enter" });
    expect(clickSpy).not.toHaveBeenCalled();

    clickSpy.mockRestore();
  });

  it("renders Google Tasks card in guest mode with keyboard accessibility and triggers on Enter and Space", () => {
    mockIsGuestMode = true;
    render(<AppMigrationDialog open={true} onOpenChange={vi.fn()} />);

    const googleTasksCard = screen.getByRole("button", {
      name: /import google tasks from takeout json/i,
    });
    expect(googleTasksCard).toHaveAttribute("tabindex", "0");

    const googleTasksInput = screen.getByLabelText(
      /upload google takeout tasks\.json file/i,
    );
    const clickSpy = vi.spyOn(googleTasksInput, "click");

    fireEvent.keyDown(googleTasksCard, { key: "Enter" });
    expect(clickSpy).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(googleTasksCard, { key: " " });
    expect(clickSpy).toHaveBeenCalledTimes(2);

    clickSpy.mockRestore();
  });

  it("renders Microsoft To Do card in registered mode with keyboard accessibility and triggers on Enter and Space", () => {
    mockIsGuestMode = false;
    render(<AppMigrationDialog open={true} onOpenChange={vi.fn()} />);

    const msTodoCard = screen.getByRole("button", {
      name: /microsoft to do import options/i,
    });
    expect(msTodoCard).toHaveAttribute("tabindex", "0");

    // Press Enter to drill down
    fireEvent.keyDown(msTodoCard, { key: "Enter" });
    expect(screen.getByText("Microsoft To Do Import")).toBeInTheDocument();

    // Test OAuth card keyboard trigger
    const connectCard = screen.getByRole("button", {
      name: /connect microsoft to do/i,
    });
    expect(connectCard).toHaveAttribute("tabindex", "0");
    fireEvent.keyDown(connectCard, { key: "Enter" });
    expect(mockPrepareMicrosoftOAuthImport).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(connectCard, { key: " " });
    expect(mockPrepareMicrosoftOAuthImport).toHaveBeenCalledTimes(2);

    // Test File upload card keyboard trigger
    const fileCard = screen.getByRole("button", {
      name: /import microsoft tasks json or outlook csv file/i,
    });
    expect(fileCard).toHaveAttribute("tabindex", "0");
    const fileInput = screen.getByLabelText(/upload microsoft tasks file/i);
    const clickSpy = vi.spyOn(fileInput, "click");

    fireEvent.keyDown(fileCard, { key: "Enter" });
    expect(clickSpy).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(fileCard, { key: " " });
    expect(clickSpy).toHaveBeenCalledTimes(2);

    clickSpy.mockRestore();

    // Back button returns to main tiles
    const backBtn = screen.getByRole("button", { name: /back to all apps/i });
    fireEvent.click(backBtn);

    // Press Space to drill down
    const msTodoCardAgain = screen.getByRole("button", {
      name: /microsoft to do import options/i,
    });
    fireEvent.keyDown(msTodoCardAgain, { key: " " });
    expect(screen.getByText("Microsoft To Do Import")).toBeInTheDocument();
  });

  it("renders Microsoft To Do card in guest mode with keyboard accessibility and triggers on Enter and Space", () => {
    mockIsGuestMode = true;
    render(<AppMigrationDialog open={true} onOpenChange={vi.fn()} />);

    const msTodoCard = screen.getByRole("button", {
      name: /microsoft to do import options/i,
    });
    expect(msTodoCard).toHaveAttribute("tabindex", "0");

    fireEvent.keyDown(msTodoCard, { key: "Enter" });
    expect(screen.getByText("Microsoft To Do Import")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /connect microsoft to do/i }),
    ).not.toBeInTheDocument();

    const fileCard = screen.getByRole("button", {
      name: /import microsoft tasks json or outlook csv file/i,
    });
    expect(fileCard).toHaveAttribute("tabindex", "0");
    const fileInput = screen.getByLabelText(/upload microsoft tasks file/i);
    const clickSpy = vi.spyOn(fileInput, "click");

    fireEvent.keyDown(fileCard, { key: "Enter" });
    expect(clickSpy).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(fileCard, { key: " " });
    expect(clickSpy).toHaveBeenCalledTimes(2);

    clickSpy.mockRestore();
  });
});
