import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SidebarProvider } from "@/components/ui/sidebar";

describe("SidebarProvider keyboard shortcut", () => {
  it("toggles on Ctrl/Cmd+B when not already handled", () => {
    const onOpenChange = vi.fn();
    render(
      <SidebarProvider open onOpenChange={onOpenChange}>
        <div />
      </SidebarProvider>,
    );

    fireEvent.keyDown(window, { key: "b", ctrlKey: true });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("ignores Ctrl/Cmd+B when a child already called preventDefault", () => {
    const onOpenChange = vi.fn();
    render(
      <SidebarProvider open onOpenChange={onOpenChange}>
        <textarea
          aria-label="Editor"
          onKeyDown={(e) => {
            if (e.key === "b" && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
            }
          }}
        />
      </SidebarProvider>,
    );

    const editor = screen.getByRole("textbox", { name: "Editor" });
    fireEvent.keyDown(editor, { key: "b", ctrlKey: true });
    expect(onOpenChange).not.toHaveBeenCalled();
  });
});
