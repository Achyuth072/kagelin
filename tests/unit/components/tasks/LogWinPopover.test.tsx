import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import React from "react";
import { LogWinPopover } from "@/components/tasks/LogWinPopover";
import { useCoarsePointer } from "@/lib/hooks/useCoarsePointer";

vi.mock("@/lib/hooks/useCoarsePointer", () => ({
  useCoarsePointer: vi.fn(),
}));

vi.mock("@/lib/hooks/useHaptic", () => ({
  useHaptic: () => ({ trigger: vi.fn() }),
}));

describe("LogWinPopover", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("does not auto-focus the input on coarse-pointer (mobile) devices", () => {
    vi.mocked(useCoarsePointer).mockReturnValue(true);
    render(<LogWinPopover />);

    fireEvent.click(screen.getByRole("button", { name: "Log a Win" }));

    const input = screen.getByLabelText("Win description");
    expect(input).not.toHaveFocus();
  });

  it("auto-focuses the input on fine-pointer (desktop) devices", () => {
    vi.mocked(useCoarsePointer).mockReturnValue(false);
    render(<LogWinPopover />);

    fireEvent.click(screen.getByRole("button", { name: "Log a Win" }));

    const input = screen.getByLabelText("Win description");
    expect(input).toHaveFocus();
  });
});
