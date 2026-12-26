import { render } from "@testing-library/react";
import { describe, it, expect } from "vitest";
import { AnimatedCountdown } from "@/components/ui/animated-countdown";

describe("AnimatedCountdown", () => {
  it("renders 25:00 for 1500 seconds", () => {
    const { container } = render(<AnimatedCountdown seconds={1500} />);
    expect(container.textContent).toBe("25:00");
  });

  it("renders 00:59 for 59 seconds", () => {
    const { container } = render(<AnimatedCountdown seconds={59} />);
    expect(container.textContent).toBe("00:59");
  });

  it("renders 00:00 for 0 seconds", () => {
    const { container } = render(<AnimatedCountdown seconds={0} />);
    expect(container.textContent).toBe("00:00");
  });

  it("clamps negative seconds to 00:00", () => {
    const { container } = render(<AnimatedCountdown seconds={-10} />);
    expect(container.textContent).toBe("00:00");
  });

  it("preserves tabular-nums class for alignment", () => {
    const { container } = render(
      <AnimatedCountdown seconds={120} className="font-mono" />,
    );
    const div = container.querySelector(".tabular-nums");
    expect(div).not.toBeNull();
    expect(div?.className).toContain("font-mono");
  });

  it("renders 120:00 for 7200 seconds (120 minutes maximum)", () => {
    const { container } = render(<AnimatedCountdown seconds={7200} />);
    expect(container.textContent).toBe("120:00");
  });

  it("renders 119:59 for 7199 seconds", () => {
    const { container } = render(<AnimatedCountdown seconds={7199} />);
    expect(container.textContent).toBe("119:59");
  });

  it("passes data-animated=false when animated prop is false", () => {
    const { getByTestId } = render(
      <AnimatedCountdown
        seconds={60}
        animated={false}
        data-testid="countdown"
      />,
    );
    expect(getByTestId("countdown")).toHaveAttribute("data-animated", "false");
  });

  it("disables animation when document is hidden to save mobile battery", () => {
    const originalHidden = Object.getOwnPropertyDescriptor(document, "hidden");
    try {
      Object.defineProperty(document, "hidden", {
        configurable: true,
        value: true,
      });

      const { getByTestId } = render(
        <AnimatedCountdown seconds={60} data-testid="countdown-hidden" />,
      );
      expect(getByTestId("countdown-hidden")).toHaveAttribute(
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
