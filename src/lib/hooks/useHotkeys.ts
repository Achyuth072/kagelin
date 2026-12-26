"use client";

import { useEffect, useLayoutEffect, useRef } from "react";

export interface UseHotkeysOptions {
  enabled?: boolean;
  preventDefault?: boolean;
  enableOnFormTags?: boolean;
  useKey?: boolean;
}

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

const FORM_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);

function isFormTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (FORM_TAGS.has(target.tagName)) return true;
  if (target.isContentEditable) return true;
  let el: HTMLElement | null = target;
  while (el) {
    const ce = el.getAttribute("contenteditable");
    if (ce !== null) {
      const lower = ce.toLowerCase();
      if (lower === "false") return false;
      if (lower === "" || lower === "true" || lower === "plaintext-only") {
        return true;
      }
    }
    el = el.parentElement;
  }
  return false;
}

interface ParsedCombo {
  mod: boolean;
  ctrl: boolean;
  meta: boolean;
  alt: boolean;
  shift: boolean;
  key: string;
  rawKey: string;
}

function parseCombo(combo: string): ParsedCombo {
  const trimmed = combo.trim();
  let rawKey = "";
  let modifierPart = "";
  if (trimmed === "+") {
    rawKey = "+";
  } else if (trimmed.endsWith("++")) {
    rawKey = "+";
    modifierPart = trimmed.slice(0, -2);
  } else {
    const lastPlus = trimmed.lastIndexOf("+");
    if (lastPlus === -1) {
      rawKey = trimmed;
    } else {
      rawKey = trimmed.slice(lastPlus + 1).trim();
      modifierPart = trimmed.slice(0, lastPlus);
    }
  }
  const parts = modifierPart
    ? modifierPart
        .split("+")
        .map((p) => p.trim())
        .filter(Boolean)
    : [];
  let mod = false;
  let ctrl = false;
  let meta = false;
  let alt = false;
  let shift = false;

  for (const part of parts) {
    switch (part.toLowerCase()) {
      case "mod":
        mod = true;
        break;
      case "ctrl":
      case "control":
        ctrl = true;
        break;
      case "meta":
      case "cmd":
      case "command":
        meta = true;
        break;
      case "alt":
      case "option":
        alt = true;
        break;
      case "shift":
        shift = true;
        break;
    }
  }

  if (rawKey.length === 1 && rawKey >= "A" && rawKey <= "Z") {
    shift = true;
  }

  return {
    mod,
    ctrl,
    meta,
    alt,
    shift,
    key: rawKey.toLowerCase(),
    rawKey,
  };
}

function matchesKey(
  event: KeyboardEvent,
  combo: ParsedCombo,
  useKey: boolean,
): boolean {
  const eventKey = event.key;
  const eventKeyLower = eventKey.toLowerCase();
  const eventCode = event.code;

  if (combo.mod) {
    if (!event.metaKey && !event.ctrlKey) return false;
  } else {
    if (combo.ctrl !== event.ctrlKey) return false;
    if (combo.meta !== event.metaKey) return false;
  }

  if (!useKey && combo.alt !== event.altKey) return false;
  if (useKey && combo.alt && !event.altKey) return false;

  if (useKey) {
    if (combo.shift && !event.shiftKey) return false;
    if (
      !combo.shift &&
      event.shiftKey &&
      combo.rawKey.length === 1 &&
      combo.rawKey >= "a" &&
      combo.rawKey <= "z"
    ) {
      return false;
    }
    return eventKey === combo.rawKey || eventKeyLower === combo.key;
  }

  if (combo.shift !== event.shiftKey) return false;

  const isAsciiAlnum =
    eventKeyLower.length === 1 &&
    ((eventKeyLower >= "a" && eventKeyLower <= "z") ||
      (eventKeyLower >= "0" && eventKeyLower <= "9"));
  const allowCodeFallback = event.altKey || !isAsciiAlnum;

  switch (combo.key) {
    case "esc":
    case "escape":
      return eventKeyLower === "escape" || eventCode === "Escape";
    case "space":
      return eventKey === " " || eventCode === "Space";
    case "enter":
      return eventKeyLower === "enter" || eventCode === "Enter";
    case "backspace":
      return eventKeyLower === "backspace" || eventCode === "Backspace";
    case "arrowup":
    case "arrowdown":
    case "arrowleft":
    case "arrowright":
      return (
        eventKeyLower === combo.key || eventCode.toLowerCase() === combo.key
      );
    default:
      if (combo.key.length === 1 && combo.key >= "a" && combo.key <= "z") {
        return (
          eventKeyLower === combo.key ||
          (allowCodeFallback && eventCode === `Key${combo.key.toUpperCase()}`)
        );
      }
      if (combo.key.length === 1 && combo.key >= "0" && combo.key <= "9") {
        return (
          eventKey === combo.key ||
          (allowCodeFallback && eventCode === `Digit${combo.key}`)
        );
      }
      return eventKeyLower === combo.key;
  }
}

export function useHotkeys(
  keys: string | readonly string[],
  callback: (event: KeyboardEvent) => void,
  options: UseHotkeysOptions = {},
): void {
  const {
    enabled = true,
    preventDefault = false,
    enableOnFormTags = false,
    useKey = false,
  } = options;

  const latestRef = useRef({
    keys,
    callback,
    preventDefault,
    enableOnFormTags,
    useKey,
  });

  useIsomorphicLayoutEffect(() => {
    latestRef.current = {
      keys,
      callback,
      preventDefault,
      enableOnFormTags,
      useKey,
    };
  });

  useEffect(() => {
    if (!enabled) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return;
      const current = latestRef.current;
      if (!current.enableOnFormTags && isFormTarget(event.target)) return;

      const list =
        typeof current.keys === "string"
          ? current.keys.split(",").map((k) => k.trim())
          : current.keys;

      const matched = list.some((comboStr) =>
        matchesKey(event, parseCombo(comboStr), current.useKey),
      );
      if (!matched) return;

      if (current.preventDefault) {
        event.preventDefault();
      }
      current.callback(event);
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [enabled]);
}
