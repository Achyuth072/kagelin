import { render, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { useHotkeys, type UseHotkeysOptions } from "@/lib/hooks/useHotkeys";

function HotkeyHarness({
  keys,
  onTrigger,
  options,
}: {
  keys: string | readonly string[];
  onTrigger: (e: KeyboardEvent) => void;
  options?: UseHotkeysOptions;
}) {
  useHotkeys(keys, onTrigger, options);
  return (
    <div>
      <input data-testid="text-input" />
      <div
        data-testid="editable"
        contentEditable
        suppressContentEditableWarning
      >
        <span data-testid="editable-child">child</span>
      </div>
    </div>
  );
}

describe("useHotkeys", () => {
  it("triggers on mod+k with metaKey or ctrlKey", () => {
    const onTrigger = vi.fn();
    render(
      <HotkeyHarness
        keys="mod+k"
        onTrigger={onTrigger}
        options={{ preventDefault: true }}
      />,
    );

    fireEvent.keyDown(document, { key: "k", metaKey: true });
    fireEvent.keyDown(document, { key: "k", ctrlKey: true });
    expect(onTrigger).toHaveBeenCalledTimes(2);
  });

  it("triggers on ? and [ with useKey", () => {
    const onQuestion = vi.fn();
    const onBracket = vi.fn();
    render(
      <>
        <HotkeyHarness
          keys="?"
          onTrigger={onQuestion}
          options={{ useKey: true }}
        />
        <HotkeyHarness
          keys="["
          onTrigger={onBracket}
          options={{ useKey: true }}
        />
      </>,
    );

    fireEvent.keyDown(document, { key: "?", shiftKey: true });
    fireEvent.keyDown(document, { key: "[" });
    expect(onQuestion).toHaveBeenCalledTimes(1);
    expect(onBracket).toHaveBeenCalledTimes(1);
  });

  it("ignores keydown events during IME composition (isComposing or keyCode 229)", () => {
    const onTrigger = vi.fn();
    render(<HotkeyHarness keys="j" onTrigger={onTrigger} />);

    fireEvent.keyDown(document, { key: "j", isComposing: true });
    fireEvent.keyDown(document, { key: "j", keyCode: 229 });
    expect(onTrigger).not.toHaveBeenCalled();

    fireEvent.keyDown(document, { key: "j" });
    expect(onTrigger).toHaveBeenCalledTimes(1);
  });

  it("ignores form inputs and contenteditable descendants unless enableOnFormTags is true", () => {
    const onTrigger = vi.fn();
    const { getByTestId } = render(
      <HotkeyHarness keys="j" onTrigger={onTrigger} />,
    );

    fireEvent.keyDown(getByTestId("text-input"), { key: "j" });
    fireEvent.keyDown(getByTestId("editable-child"), { key: "j" });
    expect(onTrigger).not.toHaveBeenCalled();
  });
});
