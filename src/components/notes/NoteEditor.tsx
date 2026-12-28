"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { AlertTriangle, Eye, Pencil } from "lucide-react";
import { parseLinkTokens } from "@/components/tasks/shared/TaskNotesRow";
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

function applyMarkdownKey(
  el: HTMLTextAreaElement,
  e: KeyboardEvent<HTMLTextAreaElement>,
): { value: string; start: number; end: number } | null {
  const { value, selectionStart: start, selectionEnd: end } = el;
  const mod = e.metaKey || e.ctrlKey;
  if (e.key === "Tab") {
    const lineStart = value.lastIndexOf("\n", start - 1) + 1;
    const rawEnd = value.indexOf("\n", end);
    const blockEnd = rawEnd === -1 ? value.length : rawEnd;
    if (e.shiftKey) {
      const lines = value.slice(lineStart, blockEnd).split("\n");
      let removedFirst = 0;
      let removedTotal = 0;
      const next = lines
        .map((ln, idx) => {
          const cut = ln.startsWith("  ") ? 2 : ln.startsWith(" ") ? 1 : 0;
          if (idx === 0) removedFirst = cut;
          removedTotal += cut;
          return ln.slice(cut);
        })
        .join("\n");
      return {
        value: value.slice(0, lineStart) + next + value.slice(blockEnd),
        start: Math.max(lineStart, start - removedFirst),
        end: Math.max(lineStart, end - removedTotal),
      };
    }
    if (start === end) {
      return {
        value: value.slice(0, start) + "  " + value.slice(end),
        start: start + 2,
        end: start + 2,
      };
    }
    const lines = value.slice(lineStart, blockEnd).split("\n");
    const next = lines.map((ln) => "  " + ln).join("\n");
    return {
      value: value.slice(0, lineStart) + next + value.slice(blockEnd),
      start: start + 2,
      end: end + lines.length * 2,
    };
  }
  if (mod && ["b", "i", "k"].includes(e.key.toLowerCase())) {
    const selected = value.slice(start, end);
    const key = e.key.toLowerCase();
    if (key === "k") {
      const label = selected || "text";
      const inserted = `[${label}](url)`;
      return {
        value: value.slice(0, start) + inserted + value.slice(end),
        start: start + label.length + 3,
        end: start + label.length + 6,
      };
    }
    const mark = key === "b" ? "**" : "*";
    return {
      value: value.slice(0, start) + mark + selected + mark + value.slice(end),
      start: start + mark.length,
      end: end + mark.length,
    };
  }
  if (e.key === "Enter" && !mod && !e.shiftKey) {
    const lineStart = value.lastIndexOf("\n", start - 1) + 1;
    const before = value.slice(lineStart, start);
    const chk = /^(\s*[-*+]\s+)\[[ xX]\]\s*(.*)$/.exec(before);
    const bul = chk ? null : /^(\s*[-*+]\s+)(.*)$/.exec(before);
    const ord = chk || bul ? null : /^(\s*)(\d+)\.\s+(.*)$/.exec(before);
    if (!chk && !bul && !ord) return null;
    const isEmpty = chk ? !chk[2] : bul ? !bul[2] : !ord![3];
    if (isEmpty) {
      return {
        value: value.slice(0, lineStart) + value.slice(start),
        start: lineStart,
        end: lineStart,
      };
    }
    const prefix = chk
      ? `${chk[1]}[ ] `
      : bul
        ? bul[1]
        : `${ord![1]}${Number(ord![2]) + 1}. `;
    return {
      value: value.slice(0, start) + "\n" + prefix + value.slice(end),
      start: start + 1 + prefix.length,
      end: start + 1 + prefix.length,
    };
  }
  return null;
}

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
  onStatusChange,
  onSaved,
  onDeleted,
  onContentChange,
  registerPurgeListener,
}: NoteEditorProps) {
  const [content, setContent] = useState(initialContent);
  const [mode, setMode] = useState<"edit" | "preview">(defaultMode);
  const [hasConflict, setHasConflict] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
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
    const result = applyMarkdownKey(e.currentTarget, e);
    if (!result) return;
    e.preventDefault();
    selectionRef.current = { start: result.start, end: result.end };
    handleChange(result.value);
  };

  const handleReload = () => applyRemote(conflictRef.current ?? null);

  const handleKeepLocal = () => {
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
              className="rounded-md border border-warning-surface-border bg-card px-2.5 py-1.5 sm:px-2 sm:py-1 font-medium text-foreground transition-colors hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Reload
            </button>
            <button
              type="button"
              onClick={handleKeepLocal}
              className="rounded-md border border-warning-surface-border bg-card px-2.5 py-1.5 sm:px-2 sm:py-1 font-medium text-foreground transition-colors hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Keep my edits
            </button>
          </div>
        </div>
      )}

      <div className="flex items-center justify-end gap-1">
        <button
          type="button"
          onClick={() => setMode(mode === "edit" ? "preview" : "edit")}
          aria-pressed={mode === "preview"}
          className="inline-flex min-h-[36px] sm:min-h-0 items-center gap-1.5 rounded-lg border border-border bg-card px-3 sm:px-2.5 py-1.5 sm:py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-secondary/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
          className="min-h-48 flex-1 space-y-3 overflow-y-auto rounded-lg border border-border/60 bg-card px-4 py-3 font-serif text-base sm:text-[15px] leading-7 text-foreground"
        >
          {content.trim() ? (
            renderMarkdown(content)
          ) : (
            <p className="text-sm text-muted-foreground">Nothing to preview.</p>
          )}
        </div>
      ) : (
        <textarea
          ref={textareaRef}
          aria-label={ariaLabel}
          placeholder={placeholder}
          autoFocus={autoFocus}
          value={content}
          onChange={(e) => handleChange(e.target.value)}
          onKeyDown={handleKeyDown}
          className="min-h-48 flex-1 resize-none rounded-lg border border-border/60 bg-card px-4 py-3 font-serif text-base sm:text-[15px] leading-7 text-foreground placeholder:text-muted-foreground focus-visible:border-border-strong focus-visible:outline-none"
        />
      )}
    </div>
  );
}
