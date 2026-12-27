import { render } from "@testing-library/react";
import { describe, it, expect } from "vitest";
import { AnimatedNumber } from "@/components/ui/animated-number";

describe("AnimatedNumber", () => {
  it("renders a numeric value", () => {
    const { container } = render(<AnimatedNumber value={42} />);
    expect(container.textContent).toBe("42");
  });

  it("parses and renders percentage suffix", () => {
    const { container } = render(<AnimatedNumber value="85%" />);
    expect(container.textContent).toBe("85%");
  });

  it("parses and renders approximation prefix and hours suffix", () => {
    const { container } = render(<AnimatedNumber value="~12.5h" />);
    expect(container.textContent).toBe("~12.5h");
  });

  it("applies Intl.NumberFormat options when format prop is provided", () => {
    const { container } = render(
      <AnimatedNumber
        value={5}
        format={{ minimumIntegerDigits: 2 }}
        suffix="m"
      />,
    );
    expect(container.textContent).toBe("05m");
  });

  it("falls back to plain text and forwards data-testid for non-numeric strings", () => {
    const { container, getByTestId } = render(
      <AnimatedNumber
        value="Not a number"
        className="text-muted-foreground"
        data-testid="fallback-num"
      />,
    );
    expect(getByTestId("fallback-num")).toHaveTextContent("Not a number");
    expect(container.querySelector(".text-muted-foreground")).not.toBeNull();
  });

  it("handles NaN and Infinity safely without rendering broken output", () => {
    const { container } = render(
      <AnimatedNumber value={Number.NaN} data-testid="nan-val" />,
    );
    expect(container.querySelector('[data-testid="nan-val"]')).not.toBeNull();
  });

  it("applies tabular-nums for stable numeric layout", () => {
    const { container } = render(
      <AnimatedNumber value={163} suffix="hr" className="font-mono" />,
    );
    const span = container.querySelector("span");
    expect(span?.className).toContain("tabular-nums");
    expect(span?.className).toContain("font-mono");
    expect(span?.textContent).toBe("163hr");
  });

  it("allows overriding animated explicitly", () => {
    const { getByTestId } = render(
      <AnimatedNumber value="16hr" animated={false} data-testid="static-num" />,
    );
    expect(getByTestId("static-num")).toHaveAttribute("data-animated", "false");
  });

  it("disables animation when document is hidden to conserve resources", () => {
    const originalHidden = Object.getOwnPropertyDescriptor(document, "hidden");
    try {
      Object.defineProperty(document, "hidden", {
        configurable: true,
        value: true,
      });
      const { getByTestId } = render(
        <AnimatedNumber value={42} data-testid="hidden-num" />,
      );
      expect(getByTestId("hidden-num")).toHaveAttribute(
        "data-animated",
        "false",
      );
    } finally {
      if (originalHidden) {
        Object.defineProperty(document, "hidden", originalHidden);
      } else {
        Object.defineProperty(document, "hidden", {
          configurable: true,
          value: false,
        });
      }
    }
  });
});
