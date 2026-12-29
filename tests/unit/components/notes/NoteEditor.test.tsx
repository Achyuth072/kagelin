import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NoteEditor } from "@/components/notes/NoteEditor";
import type { NoteVaultAdapter, VaultFileMeta } from "@/lib/vault/types";

function makeMeta(
  path: string,
  content: string,
  version = "v1",
): VaultFileMeta {
  return {
    path,
    kind: "note",
    version,
    sizeBytes: new TextEncoder().encode(content).byteLength,
    updatedAt: "2026-12-27T12:00:00.000Z",
  };
}

function makeAdapter(
  overrides: Partial<NoteVaultAdapter> = {},
): NoteVaultAdapter {
  return {
    capabilities: {
      kind: "opfs",
      userOwnedDisk: false,
      cloudSynced: false,
      requiresPermissionReverify: false,
    },
    listFiles: vi.fn(async () => []),
    readFile: vi.fn(async () => null),
    writeFile: vi.fn(async (path, content) =>
      makeMeta(path, content, `v-${content.length}`),
    ),
    deleteFile: vi.fn(async () => undefined),
    moveFile: vi.fn(async (from, to) => makeMeta(to, "", "v-moved")),
    ...overrides,
  };
}

describe("NoteEditor", () => {
  it("renders a font-serif textarea and safe Markdown preview rejecting raw HTML and unsafe URLs", () => {
    const adapter = makeAdapter();
    const markdown = [
      "# Daily Log",
      "",
      "Raw <script>alert(1)</script> and <img src=x onerror=alert(2)>",
      "",
      "Valid [Docs](https://example.com/docs) and [Mail](mailto:hi@example.com)",
      "Bad [JS](javascript:alert(1)) [Ctrl](java\tscr\nipt:alert(2)) [Data](data:text/html,<script>x</script>) [Proto](//evil.example)",
    ].join("\n");

    render(
      <NoteEditor
        path="Journal/2026/2026-12-27.md"
        initialContent={markdown}
        initialVersion="v1"
        adapter={adapter}
      />,
    );

    const textarea = screen.getByRole("textbox", { name: /note editor/i });
    expect(textarea).toHaveClass("font-serif");

    fireEvent.click(screen.getByRole("button", { name: /preview/i }));

    expect(
      screen.getByRole("heading", { name: "Daily Log", level: 1 }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Raw <script>alert\(1\)<\/script>/),
    ).toBeInTheDocument();
    expect(document.querySelector("script")).toBeNull();
    expect(document.querySelector("img")).toBeNull();

    const docsLink = screen.getByRole("link", { name: "Docs" });
    expect(docsLink).toHaveAttribute("href", "https://example.com/docs");
    expect(docsLink).toHaveAttribute("rel", "noopener noreferrer");

    const mailLink = screen.getByRole("link", { name: "Mail" });
    expect(mailLink).toHaveAttribute("href", "mailto:hi@example.com");

    expect(screen.queryByRole("link", { name: "JS" })).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Ctrl" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Data" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Proto" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText(/JS/)).toBeInTheDocument();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("supports Tab indentation, Cmd/Ctrl+B/I/K formatting, and list/checklist Enter continuation", () => {
    const adapter = makeAdapter();
    render(
      <NoteEditor
        path="Notes/ergo.md"
        initialContent="hello"
        initialVersion="v1"
        adapter={adapter}
      />,
    );

    const textarea = screen.getByRole("textbox", {
      name: /note editor/i,
    }) as HTMLTextAreaElement;

    // Tab indentation
    textarea.setSelectionRange(0, 0);
    fireEvent.keyDown(textarea, { key: "Tab" });
    expect(textarea.value).toBe("  hello");

    // Shift+Tab outdent
    fireEvent.keyDown(textarea, { key: "Tab", shiftKey: true });
    expect(textarea.value).toBe("hello");

    // Cmd/Ctrl+B bold
    textarea.setSelectionRange(0, 5);
    fireEvent.keyDown(textarea, { key: "b", ctrlKey: true });
    expect(textarea.value).toBe("**hello**");

    // Cmd/Ctrl+I italic
    textarea.setSelectionRange(0, 9);
    fireEvent.keyDown(textarea, { key: "i", metaKey: true });
    expect(textarea.value).toBe("***hello***");

    // Cmd/Ctrl+K link
    fireEvent.change(textarea, { target: { value: "docs" } });
    textarea.setSelectionRange(0, 4);
    fireEvent.keyDown(textarea, { key: "k", ctrlKey: true });
    expect(textarea.value).toBe("[docs](url)");

    // Checklist Enter continuation (- [x] -> - [ ])
    fireEvent.change(textarea, { target: { value: "- [x] Done task" } });
    textarea.setSelectionRange(15, 15);
    fireEvent.keyDown(textarea, { key: "Enter" });
    expect(textarea.value).toBe("- [x] Done task\n- [ ] ");

    // Pressing Enter on empty checklist clears prefix
    textarea.setSelectionRange(textarea.value.length, textarea.value.length);
    fireEvent.keyDown(textarea, { key: "Enter" });
    expect(textarea.value).toBe("- [x] Done task\n");

    // Ordered list continuation increments number
    fireEvent.change(textarea, { target: { value: "2. Second" } });
    textarea.setSelectionRange(9, 9);
    fireEvent.keyDown(textarea, { key: "Enter" });
    expect(textarea.value).toBe("2. Second\n3. ");
  });

  it("debounces autosave by 500ms and flushes dirty edits on unmount", async () => {
    vi.useFakeTimers();
    const onSaved = vi.fn();
    const adapter = makeAdapter();

    const { unmount } = render(
      <NoteEditor
        path="Journal/2026/2026-12-27.md"
        adapter={adapter}
        deleteOnEmpty
        onSaved={onSaved}
      />,
    );

    const textarea = screen.getByRole("textbox", { name: /note editor/i });
    fireEvent.change(textarea, { target: { value: "First thought" } });

    expect(adapter.writeFile).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(499);
    });
    expect(adapter.writeFile).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    expect(adapter.writeFile).toHaveBeenCalledTimes(1);
    expect(adapter.writeFile).toHaveBeenCalledWith(
      "Journal/2026/2026-12-27.md",
      "First thought",
      { expectedVersion: undefined },
    );
    expect(onSaved).toHaveBeenCalledTimes(1);

    // Dirty edit flushed synchronously on unmount before 500ms elapses
    fireEvent.change(textarea, { target: { value: "Updated before leaving" } });
    expect(adapter.writeFile).toHaveBeenCalledTimes(1);

    await act(async () => {
      unmount();
    });
    expect(adapter.writeFile).toHaveBeenCalledTimes(2);
    expect(adapter.writeFile).toHaveBeenLastCalledWith(
      "Journal/2026/2026-12-27.md",
      "Updated before leaving",
      { expectedVersion: "v-13" },
    );
  });

  it("cancels pending autosave synchronously when vault purge listener fires", async () => {
    vi.useFakeTimers();
    let purgeCallback: (() => void) | null = null;
    const registerPurgeListener = vi.fn((fn: () => void) => {
      purgeCallback = fn;
      return () => {
        if (purgeCallback === fn) purgeCallback = null;
      };
    });
    const adapter = makeAdapter();

    const { unmount } = render(
      <NoteEditor
        path="Journal/2026/2026-12-27.md"
        adapter={adapter}
        registerPurgeListener={registerPurgeListener}
      />,
    );

    const textarea = screen.getByRole("textbox", { name: /note editor/i });
    fireEvent.change(textarea, { target: { value: "Secret draft" } });

    expect(registerPurgeListener).toHaveBeenCalledTimes(1);
    act(() => {
      purgeCallback?.();
    });
    unmount();

    await act(async () => {
      vi.advanceTimersByTime(1000);
    });

    expect(adapter.writeFile).not.toHaveBeenCalled();
  });

  it("writes zero files for untouched empty daily note and deletes already-saved note when cleared", async () => {
    vi.useFakeTimers();
    const adapter = makeAdapter();
    const onDeleted = vi.fn();

    const first = render(
      <NoteEditor
        path="Journal/2026/2026-12-27.md"
        adapter={adapter}
        deleteOnEmpty
        onDeleted={onDeleted}
      />,
    );
    first.unmount();
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    expect(adapter.writeFile).not.toHaveBeenCalled();
    expect(adapter.deleteFile).not.toHaveBeenCalled();

    render(
      <NoteEditor
        path="Journal/2026/2026-12-27.md"
        initialContent="Saved note"
        initialVersion="v1"
        adapter={adapter}
        deleteOnEmpty
        onDeleted={onDeleted}
      />,
    );
    const textarea = screen.getByRole("textbox", { name: /note editor/i });
    fireEvent.change(textarea, { target: { value: "   " } });

    await act(async () => {
      vi.advanceTimersByTime(500);
    });

    expect(adapter.deleteFile).toHaveBeenCalledWith(
      "Journal/2026/2026-12-27.md",
      { expectedVersion: "v1" },
    );
    expect(onDeleted).toHaveBeenCalledWith("Journal/2026/2026-12-27.md");
  });

  it("reloads silently on visibilitychange when clean and shows conflict banner when dirty", async () => {
    vi.useFakeTimers();
    const readFile = vi.fn(async () => ({
      meta: makeMeta("Notes/shared.md", "Remote v2", "v2"),
      content: "Remote v2",
    }));
    const adapter = makeAdapter({ readFile });

    render(
      <NoteEditor
        path="Notes/shared.md"
        initialContent="Initial v1"
        initialVersion="v1"
        adapter={adapter}
      />,
    );

    const textarea = screen.getByRole("textbox", {
      name: /note editor/i,
    }) as HTMLTextAreaElement;

    // Clean reload on visibilitychange
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => "visible",
    });
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(textarea.value).toBe("Remote v2");
    expect(
      screen.queryByText(/external change detected/i),
    ).not.toBeInTheDocument();

    // Dirty edit + external change shows banner without overwriting local text
    readFile.mockResolvedValue({
      meta: makeMeta("Notes/shared.md", "Remote v3", "v3"),
      content: "Remote v3",
    });
    fireEvent.change(textarea, { target: { value: "My local edit" } });
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });

    expect(screen.getByText(/external change detected/i)).toBeInTheDocument();
    expect(textarea.value).toBe("My local edit");

    // Advance past debounce — autosave must stay paused while conflict banner is active
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    expect(adapter.writeFile).not.toHaveBeenCalled();

    // Keep my edits saves against the latest remote version (v3)
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /keep my edits/i }));
    });
    expect(adapter.writeFile).toHaveBeenCalledWith(
      "Notes/shared.md",
      "My local edit",
      { expectedVersion: "v3" },
    );

    // Reload discards local edits and restores external version
    readFile.mockResolvedValue({
      meta: makeMeta("Notes/shared.md", "Remote v4", "v4"),
      content: "Remote v4",
    });
    fireEvent.change(textarea, { target: { value: "Another local edit" } });
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^reload$/i }));
    });
    expect(textarea.value).toBe("Remote v4");
    expect(
      screen.queryByText(/external change detected/i),
    ).not.toBeInTheDocument();
  });

  it("renders inline bold, italic, and strikethrough Markdown without infinite recursion", () => {
    const adapter = makeAdapter();

    render(
      <NoteEditor
        path="Journal/2026/2026-12-27.md"
        initialContent="# Heading\n\nSaved from **Home** with *emphasis* and ~~old~~"
        defaultMode="preview"
        adapter={adapter}
      />,
    );

    const preview = screen.getByTestId("note-preview");
    expect(preview.querySelector("h1")).toHaveTextContent("Heading");
    expect(preview.querySelector("strong")).toHaveTextContent("Home");
    expect(preview.querySelector("em")).toHaveTextContent("emphasis");
    expect(preview.querySelector("del")).toHaveTextContent("old");
  });

  it("applies markdown formatting via toolbar buttons and hides toolbar in preview mode", () => {
    const adapter = makeAdapter();

    render(
      <NoteEditor
        path="Notes/toolbar.md"
        initialContent="hello"
        initialVersion="v1"
        adapter={adapter}
      />,
    );

    const textarea = screen.getByRole("textbox", {
      name: /note editor/i,
    }) as HTMLTextAreaElement;

    expect(
      screen.getByRole("toolbar", { name: /markdown formatting/i }),
    ).toBeInTheDocument();

    // Heading cycles # -> ## -> ### -> plain
    textarea.setSelectionRange(0, 0);
    fireEvent.click(screen.getByRole("button", { name: "Heading" }));
    expect(textarea.value).toBe("# hello");
    fireEvent.click(screen.getByRole("button", { name: "Heading" }));
    expect(textarea.value).toBe("## hello");
    fireEvent.click(screen.getByRole("button", { name: "Heading" }));
    expect(textarea.value).toBe("### hello");
    fireEvent.click(screen.getByRole("button", { name: "Heading" }));
    expect(textarea.value).toBe("hello");

    // Inline formatting: bold, italic, strikethrough, inline code
    textarea.setSelectionRange(0, 5);
    fireEvent.click(screen.getByRole("button", { name: "Bold" }));
    expect(textarea.value).toBe("**hello**");

    fireEvent.change(textarea, { target: { value: "hello" } });
    textarea.setSelectionRange(0, 5);
    fireEvent.click(screen.getByRole("button", { name: "Italic" }));
    expect(textarea.value).toBe("*hello*");

    fireEvent.change(textarea, { target: { value: "hello" } });
    textarea.setSelectionRange(0, 5);
    fireEvent.click(screen.getByRole("button", { name: "Strikethrough" }));
    expect(textarea.value).toBe("~~hello~~");

    fireEvent.change(textarea, { target: { value: "code" } });
    textarea.setSelectionRange(0, 4);
    fireEvent.click(screen.getByRole("button", { name: "Inline code" }));
    expect(textarea.value).toBe("`code`");

    // Link inserts [selected](url) and highlights "url"
    fireEvent.change(textarea, { target: { value: "docs" } });
    textarea.setSelectionRange(0, 4);
    fireEvent.click(screen.getByRole("button", { name: "Insert link" }));
    expect(textarea.value).toBe("[docs](url)");
    expect(textarea.selectionStart).toBe(7);
    expect(textarea.selectionEnd).toBe(10);

    // Line prefixes toggle on and off: bullet, checklist, blockquote
    fireEvent.change(textarea, { target: { value: "item" } });
    textarea.setSelectionRange(0, 4);
    fireEvent.click(screen.getByRole("button", { name: "Bullet list" }));
    expect(textarea.value).toBe("- item");
    fireEvent.click(screen.getByRole("button", { name: "Bullet list" }));
    expect(textarea.value).toBe("item");

    fireEvent.click(screen.getByRole("button", { name: "Checklist" }));
    expect(textarea.value).toBe("- [ ] item");
    fireEvent.click(screen.getByRole("button", { name: "Checklist" }));
    expect(textarea.value).toBe("item");

    fireEvent.click(screen.getByRole("button", { name: "Blockquote" }));
    expect(textarea.value).toBe("> item");
    fireEvent.click(screen.getByRole("button", { name: "Blockquote" }));
    expect(textarea.value).toBe("item");

    // Indent and outdent
    textarea.setSelectionRange(0, 4);
    fireEvent.click(screen.getByRole("button", { name: "Indent" }));
    expect(textarea.value).toBe("  item");
    fireEvent.click(screen.getByRole("button", { name: "Outdent" }));
    expect(textarea.value).toBe("item");

    // Toolbar hides in preview mode and returns in edit mode
    fireEvent.click(screen.getByRole("button", { name: /preview/i }));
    expect(
      screen.queryByRole("toolbar", { name: /markdown formatting/i }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /edit/i }));
    expect(
      screen.getByRole("toolbar", { name: /markdown formatting/i }),
    ).toBeInTheDocument();
  });

  it("focuses the textarea on mount only when autoFocus is true", () => {
    const adapter = makeAdapter();
    const { unmount } = render(
      <NoteEditor
        path="Journal/2026/2026-12-27.md"
        initialContent="Hello"
        initialVersion="v1"
        adapter={adapter}
        autoFocus
      />,
    );
    expect(screen.getByRole("textbox", { name: /note editor/i })).toHaveFocus();
    unmount();

    render(
      <NoteEditor
        path="Journal/2026/2026-12-27.md"
        initialContent="Hello"
        initialVersion="v1"
        adapter={adapter}
        autoFocus={false}
      />,
    );
    expect(
      screen.getByRole("textbox", { name: /note editor/i }),
    ).not.toHaveFocus();
  });

  it("exits the editor on Escape without trapping keyboard focus (WCAG 2.1.2)", () => {
    const adapter = makeAdapter();
    const onParentKeyDown = vi.fn();

    render(
      <div onKeyDown={onParentKeyDown}>
        <NoteEditor
          path="Journal/2026/2026-12-27.md"
          initialContent="Hello"
          initialVersion="v1"
          adapter={adapter}
          autoFocus
        />
      </div>,
    );

    const textarea = screen.getByRole("textbox", { name: /note editor/i });
    expect(textarea).toHaveFocus();
    expect(textarea).toHaveAccessibleDescription(/escape to leave the editor/i);

    fireEvent.keyDown(textarea, { key: "Escape" });
    expect(textarea).not.toHaveFocus();
    expect(onParentKeyDown).not.toHaveBeenCalled();
  });
});
