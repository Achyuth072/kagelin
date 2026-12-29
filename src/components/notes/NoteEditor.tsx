"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import {
  AlertTriangle,
  Bold,
  Code,
  Eye,
  Heading,
  IndentDecrease,
  IndentIncrease,
  Italic,
  Link2,
  List,
  ListTodo,
  Pencil,
  Quote,
  Strikethrough,
  type LucideIcon,
} from "lucide-react";
import {
  applyMarkdownCommand,
  applyMarkdownKey,
  type MarkdownCommand,
} from "@/components/notes/markdownCommands";
import { parseLinkTokens } from "@/components/tasks/shared/TaskNotesRow";
import { useHaptic } from "@/lib/hooks/useHaptic";
import { cn } from "@/lib/utils";
import {
  VaultConflictError,
  type NoteVaultAdapter,
  type VaultFileMeta,
  type VaultFileRead,
} from "@/lib/vault/types";

export type NoteSaveState =
  "idle" | "dirty" | "saving" | "saved" | "conflict" | "error";

export interface NoteEditorStatus {
  saveState: NoteSaveState;
  wordCount: number;
  errorMessage: string | null;
}

export interface NoteEditorProps {
  path: string;
  initialContent?: string;
  initialVersion?: string;
  adapter: NoteVaultAdapter;
  deleteOnEmpty?: boolean;
  placeholder?: string;
  ariaLabel?: string;
  defaultMode?: "edit" | "preview";
  autoFocus?: boolean;
  className?: string;
  toolbarBgClassName?: string;
  onStatusChange?: (status: NoteEditorStatus) => void;
  onSaved?: (meta: VaultFileMeta, content: string) => void;
  onDeleted?: (path: string) => void;
  onContentChange?: (content: string) => void;
  registerPurgeListener?: (fn: () => void) => () => void;
}

const AUTOSAVE_MS = 500;
const ALLOWED_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);
const CONTROL_CHARS_RE = /[\x00-\x1f\x7f]+/g;
const INLINE_RE_SOURCE =
  "(`[^`]+`|\\*\\*[^*]+\\*\\*|~~[^~]+~~|\\*[^*]+\\*|\\[([^\\]]+)\\]\\(([^)]+)\\))";

export function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

export function sanitizeMarkdownUrl(rawUrl: string): string | null {
  const cleaned = rawUrl.replace(CONTROL_CHARS_RE, "").trim();
  if (!cleaned) return null;
  try {
    const parsed = new URL(cleaned);
    return ALLOWED_PROTOCOLS.has(parsed.protocol) ? parsed.href : null;
  } catch {
    return null;
  }
}

function renderInline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let k = 0;
  // Local regex per call: recursive bold/italic/strikethrough must not reset an outer lastIndex.
  const re = new RegExp(INLINE_RE_SOURCE, "g");
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) out.push(...parseLinkTokens(text.slice(last, m.index)));
    const tok = m[0];
    if (m[2] !== undefined && m[3] !== undefined) {
      const safe = sanitizeMarkdownUrl(m[3]);
      out.push(
        safe ? (
          <a
            key={`l${k++}`}
            href={safe}
            target="_blank"
            rel="noopener noreferrer"
            className="text-brand-text underline decoration-brand/40 underline-offset-2 hover:decoration-brand"
          >
            {m[2]}
          </a>
        ) : (
          <span key={`l${k++}`}>{m[2]}</span>
        ),
      );
    } else if (tok.startsWith("`")) {
      out.push(
        <code
          key={`c${k++}`}
          className="rounded bg-secondary px-1 py-0.5 font-mono text-[0.875em]"
        >
          {tok.slice(1, -1)}
        </code>,
      );
    } else if (tok.startsWith("**")) {
      out.push(
        <strong key={`b${k++}`} className="font-semibold">
          {renderInline(tok.slice(2, -2))}
        </strong>,
      );
    } else if (tok.startsWith("~~")) {
      out.push(
        <del key={`s${k++}`} className="text-muted-foreground line-through">
          {renderInline(tok.slice(2, -2))}
        </del>,
      );
    } else {
      out.push(
        <em key={`i${k++}`} className="italic">
          {renderInline(tok.slice(1, -1))}
        </em>,
      );
    }
    last = m.index + tok.length;
  }
  if (last < text.length) out.push(...parseLinkTokens(text.slice(last)));
  return out;
}

const HEADING_CLASSES = [
  "text-xl font-semibold tracking-tight",
  "text-lg font-semibold tracking-tight",
  "text-base font-semibold",
  "text-sm font-semibold",
  "text-sm font-medium",
  "text-xs font-medium uppercase tracking-wider text-muted-foreground",
];

function renderMarkdown(markdown: string): ReactNode[] {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  for (let i = 0; i < lines.length;) {
    const line = lines[i];
    if (!line.trim()) {
      i += 1;
    } else if (line.startsWith("```")) {
      const code: string[] = [];
      for (i += 1; i < lines.length && !lines[i].startsWith("```"); i += 1) {
        code.push(lines[i]);
      }
      if (i < lines.length) i += 1;
      blocks.push(
        <pre
          key={`pre${i}`}
          className="overflow-x-auto rounded-lg border border-border bg-secondary/50 p-3 font-mono text-xs leading-relaxed"
        >
          <code>{code.join("\n")}</code>
        </pre>,
      );
    } else if (/^(#{1,6})\s+(.*)$/.test(line)) {
      const [, hashes, text] = /^(#{1,6})\s+(.*)$/.exec(line)!;
      const Tag = `h${hashes.length}` as
        "h1" | "h2" | "h3" | "h4" | "h5" | "h6";
      blocks.push(
        <Tag key={`h${i}`} className={HEADING_CLASSES[hashes.length - 1]}>
          {renderInline(text)}
        </Tag>,
      );
      i += 1;
    } else if (/^(?:---|\*\*\*|___)\s*$/.test(line)) {
      blocks.push(<hr key={`hr${i}`} className="border-border/70" />);
      i += 1;
    } else if (line.startsWith(">")) {
      const quoted: string[] = [];
      while (i < lines.length && lines[i].startsWith(">")) {
        quoted.push(lines[i++].replace(/^>\s?/, ""));
      }
      blocks.push(
        <blockquote
          key={`q${i}`}
          className="border-l-2 border-border-strong pl-3 text-muted-foreground italic"
        >
          {renderInline(quoted.join(" "))}
        </blockquote>,
      );
    } else if (/^[-*+]\s+/.test(line)) {
      const items: ReactNode[] = [];
      while (i < lines.length && /^[-*+]\s+/.test(lines[i])) {
        const cur = lines[i++];
        const chk = /^[-*+]\s+\[([ xX])\]\s*(.*)$/.exec(cur);
        const done = chk?.[1].toLowerCase() === "x";
        items.push(
          <li key={`li${i}`} className="flex items-start gap-2">
            {chk ? (
              <>
                <input
                  type="checkbox"
                  checked={done}
                  readOnly
                  className="mt-1.5 h-3.5 w-3.5 shrink-0 accent-brand"
                />
                <span
                  className={
                    done ? "text-muted-foreground line-through" : undefined
                  }
                >
                  {renderInline(chk[2])}
                </span>
              </>
            ) : (
              <>
                <span
                  className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-muted-foreground"
                  aria-hidden
                />
                <span>{renderInline(cur.replace(/^[-*+]\s+/, ""))}</span>
              </>
            )}
          </li>,
        );
      }
      blocks.push(
        <ul key={`ul${i}`} className="space-y-1 pl-1">
          {items}
        </ul>,
      );
    } else if (/^\d+\.\s+/.test(line)) {
      const items: ReactNode[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i])) {
        items.push(
          <li key={`oi${i}`}>
            {renderInline(lines[i++].replace(/^\d+\.\s+/, ""))}
          </li>,
        );
      }
      blocks.push(
        <ol key={`ol${i}`} className="list-decimal space-y-1 pl-5">
          {items}
        </ol>,
      );
    } else {
      const para: string[] = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        !/^(```|#{1,6}\s|>|[-*+]\s|\d+\.\s|(?:---|\*\*\*|___)\s*$)/.test(
          lines[i],
        )
      ) {
        para.push(lines[i++]);
      }
      blocks.push(
        <p key={`p${i}`} className="whitespace-pre-wrap leading-7">
          {renderInline(para.join("\n"))}
        </p>,
      );
    }
  }
  return blocks;
}

const TOOLBAR_ITEMS: {
  command: MarkdownCommand;
  label: string;
  icon: LucideIcon;
  dividerAfter?: boolean;
}[] = [
  { command: "heading", label: "Heading", icon: Heading, dividerAfter: true },
  { command: "bold", label: "Bold", icon: Bold },
  { command: "italic", label: "Italic", icon: Italic },
  { command: "strikethrough", label: "Strikethrough", icon: Strikethrough },
  { command: "code", label: "Inline code", icon: Code },
  { command: "link", label: "Insert link", icon: Link2, dividerAfter: true },
  { command: "bullet", label: "Bullet list", icon: List },
  { command: "checklist", label: "Checklist", icon: ListTodo },
  { command: "quote", label: "Blockquote", icon: Quote, dividerAfter: true },
  { command: "outdent", label: "Outdent", icon: IndentDecrease },
  { command: "indent", label: "Indent", icon: IndentIncrease },
];

export function NoteEditor({
  path,
  initialContent = "",
  initialVersion,
  adapter,
  deleteOnEmpty = false,
  placeholder = "Start writing…",
  ariaLabel = "Note editor",
  defaultMode = "edit",
  autoFocus = false,
  className,
  toolbarBgClassName = "bg-background",
  onStatusChange,
  onSaved,
  onDeleted,
  onContentChange,
  registerPurgeListener,
}: NoteEditorProps) {
  const { trigger } = useHaptic();
  const kbdHintId = useId();
  const [content, setContent] = useState(initialContent);
  const [mode, setMode] = useState<"edit" | "preview">(defaultMode);
  const [hasConflict, setHasConflict] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const didAutoFocusRef = useRef(false);
  const selectionRef = useRef<{ start: number; end: number } | null>(null);
  const contentRef = useRef(initialContent);
  const versionRef = useRef<string | undefined>(initialVersion);
  const dirtyRef = useRef(false);
  const purgedRef = useRef(false);
  const inFlightRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const conflictRef = useRef<VaultFileRead | null | undefined>(undefined);
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  const optsRef = useRef({
    deleteOnEmpty,
    onStatusChange,
    onSaved,
    onDeleted,
    onContentChange,
  });

  useEffect(() => {
    optsRef.current = {
      deleteOnEmpty,
      onStatusChange,
      onSaved,
      onDeleted,
      onContentChange,
    };
  });

  useEffect(() => {
    optsRef.current.onStatusChange?.({
      saveState: initialVersion ? "saved" : "idle",
      wordCount: countWords(initialContent),
      errorMessage: null,
    });
  }, [initialContent, initialVersion]);

  useEffect(() => {
    if (autoFocus && mode === "edit" && !didAutoFocusRef.current) {
      didAutoFocusRef.current = true;
      textareaRef.current?.focus();
    }
  }, [autoFocus, mode]);

  useLayoutEffect(() => {
    const sel = selectionRef.current;
    if (sel && textareaRef.current) {
      textareaRef.current.setSelectionRange(sel.start, sel.end);
      selectionRef.current = null;
    }
  }, [content]);

  const emitStatus = useCallback(
    (
      saveState: NoteSaveState,
      text: string,
      errorMessage: string | null = null,
    ) => {
      optsRef.current.onStatusChange?.({
        saveState,
        wordCount: countWords(text),
        errorMessage,
      });
    },
    [],
  );

  const clearTimer = () => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const applyRemote = useCallback(
    (remote: VaultFileRead | null) => {
      const hadVersion = versionRef.current !== undefined;
      const nextText = remote?.content ?? "";
      conflictRef.current = undefined;
      setHasConflict(false);
      dirtyRef.current = false;
      versionRef.current = remote?.meta.version;
      contentRef.current = nextText;
      setContent(nextText);
      optsRef.current.onContentChange?.(nextText);
      if (remote) optsRef.current.onSaved?.(remote.meta, nextText);
      else if (hadVersion) optsRef.current.onDeleted?.(path);
      emitStatus(remote ? "saved" : "idle", nextText);
    },
    [path, emitStatus],
  );

  const handleMutationError = async (err: unknown, fallback: string) => {
    if (purgedRef.current) return;
    dirtyRef.current = true;
    if (err instanceof VaultConflictError) {
      const remote = await adapter.readFile(path).catch(() => null);
      if (purgedRef.current) return;
      conflictRef.current = remote;
      setHasConflict(true);
      emitStatus("conflict", contentRef.current);
      return;
    }
    emitStatus(
      "error",
      contentRef.current,
      err instanceof Error ? err.message : fallback,
    );
  };

  const persistRef = useRef<(target: string) => void>(() => undefined);
  useEffect(() => {
    persistRef.current = (target: string) => {
      if (purgedRef.current || !dirtyRef.current) return;
      if (conflictRef.current !== undefined) return;
      clearTimer();

      const isDelete = optsRef.current.deleteOnEmpty && target.trim() === "";
      if (isDelete && versionRef.current === undefined) {
        dirtyRef.current = false;
        emitStatus("idle", target);
        return;
      }

      dirtyRef.current = false;
      inFlightRef.current = true;
      emitStatus("saving", target);
      queueRef.current = queueRef.current.then(async () => {
        try {
          if (isDelete) {
            await adapter.deleteFile(path, {
              expectedVersion: versionRef.current,
            });
            if (purgedRef.current) return;
            versionRef.current = undefined;
            optsRef.current.onDeleted?.(path);
            emitStatus("idle", contentRef.current);
          } else {
            const meta = await adapter.writeFile(path, target, {
              expectedVersion: versionRef.current,
            });
            if (purgedRef.current) return;
            versionRef.current = meta.version;
            optsRef.current.onSaved?.(meta, target);
            emitStatus(
              contentRef.current === target ? "saved" : "dirty",
              contentRef.current,
            );
          }
        } catch (err) {
          await handleMutationError(
            err,
            isDelete ? "Delete failed" : "Save failed",
          );
        } finally {
          inFlightRef.current = false;
        }
      });
    };
  });

  useEffect(() => {
    if (!registerPurgeListener) return;
    return registerPurgeListener(() => {
      purgedRef.current = true;
      clearTimer();
      dirtyRef.current = false;
      conflictRef.current = undefined;
      contentRef.current = "";
      versionRef.current = undefined;
      setHasConflict(false);
      setContent("");
    });
  }, [registerPurgeListener]);

  useEffect(() => {
    return () => {
      clearTimer();
      if (!purgedRef.current && dirtyRef.current) {
        persistRef.current(contentRef.current);
      }
    };
  }, [adapter, path]);

  useEffect(() => {
    const checkExternal = async () => {
      if (purgedRef.current || inFlightRef.current) return;
      const remote = await adapter.readFile(path).catch(() => undefined);
      if (remote === undefined || purgedRef.current || inFlightRef.current) {
        return;
      }
      if (remote?.meta.version === versionRef.current) return;
      if (!dirtyRef.current) {
        applyRemote(remote);
      } else {
        clearTimer();
        conflictRef.current = remote;
        setHasConflict(true);
        emitStatus("conflict", contentRef.current);
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") void checkExternal();
    };
    const onFocus = () => void checkExternal();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onFocus);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onFocus);
    };
  }, [adapter, path, applyRemote, emitStatus]);

  const handleChange = (next: string) => {
    contentRef.current = next;
    setContent(next);
    optsRef.current.onContentChange?.(next);
    if (purgedRef.current) return;
    dirtyRef.current = true;
    emitStatus(conflictRef.current !== undefined ? "conflict" : "dirty", next);
    if (conflictRef.current !== undefined) return;
    clearTimer();
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      persistRef.current(contentRef.current);
    }, AUTOSAVE_MS);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.blur();
      return;
    }
    const result = applyMarkdownKey(e.currentTarget, e);
    if (!result) return;
    e.preventDefault();
    selectionRef.current = { start: result.start, end: result.end };
    handleChange(result.value);
  };

  const handleToolbarCommand = (command: MarkdownCommand) => {
    trigger("tick");
    const el = textareaRef.current;
    const start = el ? el.selectionStart : contentRef.current.length;
    const end = el ? el.selectionEnd : contentRef.current.length;
    const result = applyMarkdownCommand(
      contentRef.current,
      start,
      end,
      command,
    );
    selectionRef.current = { start: result.start, end: result.end };
    handleChange(result.value);
    el?.focus();
  };

  const handleReload = () => {
    trigger("tick");
    applyRemote(conflictRef.current ?? null);
  };

  const handleKeepLocal = () => {
    trigger("thud");
    const remote = conflictRef.current ?? null;
    versionRef.current = remote?.meta.version;
    conflictRef.current = undefined;
    setHasConflict(false);
    dirtyRef.current = true;
    persistRef.current(contentRef.current);
  };

  return (
    <div className={cn("flex min-h-0 flex-1 flex-col gap-2", className)}>
      {hasConflict && (
        <div
          role="alert"
          data-testid="note-conflict-banner"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning-surface-border bg-warning-surface px-3 py-2 text-xs text-warning-surface-foreground"
        >
          <span className="flex items-center gap-1.5 font-medium">
            <AlertTriangle
              className="h-3.5 w-3.5 shrink-0"
              aria-hidden
              strokeWidth={2.25}
            />
            External change detected
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleReload}
              className="relative before:absolute before:-inset-y-2 before:inset-x-0 sm:before:hidden before:content-[''] rounded-md border border-warning-surface-border bg-card px-2.5 py-1.5 sm:px-2 sm:py-1 font-medium text-foreground transition-colors hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Reload
            </button>
            <button
              type="button"
              onClick={handleKeepLocal}
              className="relative before:absolute before:-inset-y-2 before:inset-x-0 sm:before:hidden before:content-[''] rounded-md border border-warning-surface-border bg-card px-2.5 py-1.5 sm:px-2 sm:py-1 font-medium text-foreground transition-colors hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Keep my edits
            </button>
          </div>
        </div>
      )}

      <div
        className={cn(
          "sticky top-0 z-10 -mt-1 flex items-center justify-between gap-2 py-1",
          toolbarBgClassName,
        )}
      >
        {mode === "edit" ? (
          <div
            role="toolbar"
            aria-label="Markdown formatting"
            className="flex min-w-0 max-w-full items-center gap-0.5 overflow-x-auto rounded-lg border border-border/80 bg-card p-0.5"
          >
            {TOOLBAR_ITEMS.map(
              ({ command, label, icon: Icon, dividerAfter }) => (
                <div key={command} className="flex shrink-0 items-center">
                  <button
                    type="button"
                    aria-label={label}
                    title={label}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleToolbarCommand(command)}
                    className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7 items-center justify-center rounded-md p-2 sm:p-0 text-muted-foreground transition-colors duration-150 hover:bg-secondary/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Icon className="h-4 w-4" aria-hidden strokeWidth={2.25} />
                  </button>
                  {dividerAfter && (
                    <span
                      aria-hidden
                      className="mx-0.5 h-4 w-px shrink-0 bg-border/80"
                    />
                  )}
                </div>
              ),
            )}
          </div>
        ) : (
          <div className="flex-1" />
        )}
        <button
          type="button"
          onClick={() => {
            trigger("toggle");
            setMode(mode === "edit" ? "preview" : "edit");
          }}
          aria-pressed={mode === "preview"}
          className="inline-flex min-h-[44px] sm:min-h-0 sm:h-8 shrink-0 items-center gap-1.5 rounded-lg border border-border/80 bg-card px-3 text-xs font-medium text-muted-foreground transition-colors duration-150 hover:bg-secondary/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {mode === "preview" ? (
            <>
              <Pencil className="h-3.5 w-3.5" aria-hidden strokeWidth={2.25} />
              Edit
            </>
          ) : (
            <>
              <Eye className="h-3.5 w-3.5" aria-hidden strokeWidth={2.25} />
              Preview
            </>
          )}
        </button>
      </div>

      {mode === "preview" ? (
        <div
          data-testid="note-preview"
          className="min-h-32 sm:min-h-48 flex-1 space-y-3 overflow-y-auto rounded-lg border border-border/60 bg-card px-4 py-3 font-serif text-base sm:text-[15px] leading-7 text-foreground"
        >
          {content.trim() ? (
            renderMarkdown(content)
          ) : (
            <p className="text-sm text-muted-foreground">Nothing to preview.</p>
          )}
        </div>
      ) : (
        <>
          <span id={kbdHintId} className="sr-only">
            Press Tab to indent, Shift+Tab to outdent, or Escape to leave the
            editor.
          </span>
          <textarea
            ref={textareaRef}
            aria-label={ariaLabel}
            aria-describedby={kbdHintId}
            placeholder={placeholder}
            autoFocus={autoFocus}
            value={content}
            onChange={(e) => handleChange(e.target.value)}
            onKeyDown={handleKeyDown}
            className="min-h-32 sm:min-h-48 flex-1 resize-none rounded-lg border border-border/60 bg-card px-4 py-3 font-serif text-base sm:text-[15px] leading-7 text-foreground placeholder:text-muted-foreground focus-visible:border-border-strong focus-visible:outline-none"
          />
        </>
      )}
    </div>
  );
}
