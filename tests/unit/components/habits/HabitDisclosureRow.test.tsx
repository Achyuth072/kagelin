import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { Settings2 } from "lucide-react";
import { HabitDisclosureRow } from "@/components/habits/shared/HabitDisclosureRow";

vi.mock("@/lib/hooks/useHaptic", () => ({
  useHaptic: () => ({ trigger: vi.fn(), isPhone: false }),
}));

describe("HabitDisclosureRow", () => {
  it("renders flat-matte interactive affordances and toggles aria-expanded", () => {
    const onOpenChange = vi.fn();
    render(
      <HabitDisclosureRow
        icon={<Settings2 className="h-4 w-4" strokeWidth={2.25} />}
        label="More options"
        summary="Daily"
        open={false}
        onOpenChange={onOpenChange}
      />,
    );

    const button = screen.getByRole("button", { name: /More options/i });
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(button.className).toContain("border-border/80");
    expect(button.className).toContain("bg-secondary/40");
    expect(button.className).toContain("min-h-[44px]");
    expect(button.className).toContain("cursor-pointer");
    expect(button.className).not.toMatch(/shadow-|bg-gradient|backdrop-blur/);

    fireEvent.click(button);
    expect(onOpenChange).toHaveBeenCalledWith(true);
  });
});
