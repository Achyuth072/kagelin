import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

describe("Tabs pillLayoutId", () => {
  it("does not render a sliding pill when pillLayoutId is omitted", () => {
    render(
      <Tabs value="a">
        <TabsList>
          <TabsTrigger value="a">Alpha</TabsTrigger>
          <TabsTrigger value="b">Beta</TabsTrigger>
        </TabsList>
      </Tabs>,
    );

    const tabA = screen.getByRole("tab", { name: "Alpha" });
    const tabB = screen.getByRole("tab", { name: "Beta" });

    expect(tabA.querySelector("[data-tab-pill]")).toBeNull();
    expect(tabB.querySelector("[data-tab-pill]")).toBeNull();
  });

  it("renders the sliding pill only inside the active controlled tab and moves it on value change", () => {
    const { rerender } = render(
      <Tabs value="a">
        <TabsList pillLayoutId="test-controlled-pill">
          <TabsTrigger value="a">
            <span data-label="a">Alpha</span>
          </TabsTrigger>
          <TabsTrigger value="b">
            <span data-label="b">Beta</span>
          </TabsTrigger>
        </TabsList>
      </Tabs>,
    );

    const tabA = screen.getByRole("tab", { name: "Alpha" });
    const tabB = screen.getByRole("tab", { name: "Beta" });

    expect(tabA.querySelector("[data-tab-pill]")).not.toBeNull();
    expect(tabB.querySelector("[data-tab-pill]")).toBeNull();
    // Pill must not shadow consumer's first <span>
    expect(tabA.querySelector("span")).toHaveAttribute("data-label", "a");

    rerender(
      <Tabs value="b">
        <TabsList pillLayoutId="test-controlled-pill">
          <TabsTrigger value="a">
            <span data-label="a">Alpha</span>
          </TabsTrigger>
          <TabsTrigger value="b">
            <span data-label="b">Beta</span>
          </TabsTrigger>
        </TabsList>
      </Tabs>,
    );

    expect(tabA.querySelector("[data-tab-pill]")).toBeNull();
    expect(tabB.querySelector("[data-tab-pill]")).not.toBeNull();
  });

  it("tracks uncontrolled defaultValue tabs and moves the pill on selection", () => {
    const onValueChange = vi.fn();
    render(
      <Tabs defaultValue="local" onValueChange={onValueChange}>
        <TabsList pillLayoutId="test-uncontrolled-pill">
          <TabsTrigger value="local">Local</TabsTrigger>
          <TabsTrigger value="cloud">Cloud</TabsTrigger>
        </TabsList>
      </Tabs>,
    );

    const localTab = screen.getByRole("tab", { name: "Local" });
    const cloudTab = screen.getByRole("tab", { name: "Cloud" });

    expect(localTab.querySelector("[data-tab-pill]")).not.toBeNull();
    expect(cloudTab.querySelector("[data-tab-pill]")).toBeNull();

    fireEvent.mouseDown(cloudTab);

    expect(onValueChange).toHaveBeenCalledWith("cloud");
    expect(localTab.querySelector("[data-tab-pill]")).toBeNull();
    expect(cloudTab.querySelector("[data-tab-pill]")).not.toBeNull();
  });

  it("uses brand pill styling when variant is brand", () => {
    render(
      <Tabs value="a">
        <TabsList variant="brand" pillLayoutId="test-brand-pill">
          <TabsTrigger value="a">Alpha</TabsTrigger>
          <TabsTrigger value="b">Beta</TabsTrigger>
        </TabsList>
      </Tabs>,
    );

    const pill = screen
      .getByRole("tab", { name: "Alpha" })
      .querySelector("[data-tab-pill]");
    expect(pill).toHaveClass("bg-brand", "border-brand/20");
  });
});
