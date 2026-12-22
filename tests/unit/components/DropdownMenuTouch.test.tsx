import React from "react";
import { describe, it, expect, vi, beforeAll } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

beforeAll(() => {
  if (typeof window.PointerEvent === "undefined") {
    class MockPointerEvent extends MouseEvent {
      readonly pointerType: string;
      readonly pointerId: number;
      constructor(type: string, init: PointerEventInit = {}) {
        super(type, init);
        this.pointerType = init.pointerType ?? "mouse";
        this.pointerId = init.pointerId ?? 1;
      }
    }
    Object.defineProperty(window, "PointerEvent", {
      value: MockPointerEvent,
      writable: true,
    });
  }
});

function renderMenu(onSearch: () => void, onSettings = () => {}) {
  return render(
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button">More options</button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={onSearch}>Search</DropdownMenuItem>
        <DropdownMenuItem onClick={onSettings}>Settings</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>,
  );
}

describe("DropdownMenu touch pointerdown -> pointerup guard", () => {
  it("does not trigger the first menu item when touch pointerup lands on it from the opening press", () => {
    const onSearch = vi.fn();
    renderMenu(onSearch);

    const trigger = screen.getByRole("button", { name: "More options" });
    fireEvent(
      trigger,
      new PointerEvent("pointerdown", {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerType: "touch",
      }),
    );

    const searchItem = screen.getByRole("menuitem", { name: "Search" });
    fireEvent(
      searchItem,
      new PointerEvent("pointerup", {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerType: "touch",
      }),
    );

    expect(onSearch).not.toHaveBeenCalled();
    expect(screen.getByRole("menu")).toBeInTheDocument();
  });

  it("triggers the menu item on a deliberate subsequent touch tap", () => {
    const onSearch = vi.fn();
    renderMenu(onSearch);

    const trigger = screen.getByRole("button", { name: "More options" });
    fireEvent(
      trigger,
      new PointerEvent("pointerdown", {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerType: "touch",
      }),
    );
    const searchItem = screen.getByRole("menuitem", { name: "Search" });
    fireEvent(
      searchItem,
      new PointerEvent("pointerup", {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerType: "touch",
      }),
    );
    expect(onSearch).not.toHaveBeenCalled();

    fireEvent(
      searchItem,
      new PointerEvent("pointerdown", {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerType: "touch",
      }),
    );
    fireEvent(
      searchItem,
      new PointerEvent("pointerup", {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerType: "touch",
      }),
    );
    fireEvent.click(searchItem);

    expect(onSearch).toHaveBeenCalledTimes(1);
  });

  it("clears the touch guard when pointerup lands on the trigger", () => {
    const onSearch = vi.fn();
    renderMenu(onSearch);

    const trigger = screen.getByRole("button", { name: "More options" });
    fireEvent(
      trigger,
      new PointerEvent("pointerdown", {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerType: "touch",
      }),
    );
    fireEvent(
      trigger,
      new PointerEvent("pointerup", {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerType: "touch",
      }),
    );

    const searchItem = screen.getByRole("menuitem", { name: "Search" });
    fireEvent(
      searchItem,
      new PointerEvent("pointerdown", {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerType: "touch",
      }),
    );
    fireEvent(
      searchItem,
      new PointerEvent("pointerup", {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerType: "touch",
      }),
    );
    fireEvent.click(searchItem);

    expect(onSearch).toHaveBeenCalledTimes(1);
  });

  it("preserves mouse press-drag-release selection", () => {
    const onSearch = vi.fn();
    renderMenu(onSearch);

    const trigger = screen.getByRole("button", { name: "More options" });
    fireEvent(
      trigger,
      new PointerEvent("pointerdown", {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerType: "mouse",
      }),
    );

    const searchItem = screen.getByRole("menuitem", { name: "Search" });
    fireEvent(
      searchItem,
      new PointerEvent("pointerup", {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerType: "mouse",
      }),
    );

    expect(onSearch).toHaveBeenCalledTimes(1);
  });
});
