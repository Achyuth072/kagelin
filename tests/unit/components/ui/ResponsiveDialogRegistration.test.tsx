import { render } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { ResponsiveDialog } from "@/components/ui/responsive-dialog";
import { useUiStore } from "@/lib/store/uiStore";

vi.mock("@/lib/hooks/useMediaQuery", () => ({
  useMediaQuery: () => false,
}));

vi.mock("@/lib/hooks/useBackNavigation", () => ({
  useBackNavigation: vi.fn(),
}));

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DialogClose: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DialogContent: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DialogDescription: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DialogFooter: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DialogHeader: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DialogTitle: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DialogTrigger: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

vi.mock("@/components/ui/drawer", () => ({
  Drawer: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DrawerClose: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DrawerContent: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DrawerDescription: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DrawerFooter: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DrawerHeader: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DrawerTitle: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DrawerTrigger: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  preventTouchAutoFocus: vi.fn(),
}));

describe("ResponsiveDialog open-state registration", () => {
  beforeEach(() => {
    useUiStore.setState({
      openDialogIds: {},
      activeDialogCount: 0,
    });
  });

  it("registers and unregisters its open state in uiStore with a stable ID", () => {
    const { rerender, unmount } = render(
      <ResponsiveDialog open={true} onOpenChange={vi.fn()}>
        <div>Dialog body</div>
      </ResponsiveDialog>,
    );

    expect(useUiStore.getState().activeDialogCount).toBe(1);
    const ids = Object.keys(useUiStore.getState().openDialogIds ?? {});
    expect(ids).toHaveLength(1);

    rerender(
      <ResponsiveDialog open={false} onOpenChange={vi.fn()}>
        <div>Dialog body</div>
      </ResponsiveDialog>,
    );
    expect(useUiStore.getState().activeDialogCount).toBe(0);

    rerender(
      <ResponsiveDialog open={true} onOpenChange={vi.fn()}>
        <div>Dialog body</div>
      </ResponsiveDialog>,
    );
    expect(useUiStore.getState().activeDialogCount).toBe(1);
    expect(Object.keys(useUiStore.getState().openDialogIds ?? {})).toEqual(ids);

    unmount();
    expect(useUiStore.getState().activeDialogCount).toBe(0);
  });
});
