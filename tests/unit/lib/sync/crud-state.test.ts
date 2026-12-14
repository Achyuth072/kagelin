import { describe, it, expect } from "vitest";
import {
  applyCrudTransition,
  applyTaskCrudTransition,
} from "@/lib/sync/crud-state";

describe("applyCrudTransition", () => {
  it("clean event + edit → pending_update", () => {
    const result = applyCrudTransition(null, "edit");
    expect(result).toEqual({ newState: "pending_update", hardDelete: false });
  });

  it("clean event + delete → pending_delete tombstone", () => {
    const result = applyCrudTransition(null, "delete");
    expect(result).toEqual({ newState: "pending_delete", hardDelete: false });
  });

  it("pending_create + edit → stays pending_create", () => {
    const result = applyCrudTransition("pending_create", "edit");
    expect(result).toEqual({ newState: "pending_create", hardDelete: false });
  });

  it("pending_create + delete → hard-delete, no remote call needed", () => {
    const result = applyCrudTransition("pending_create", "delete");
    expect(result).toEqual({ newState: null, hardDelete: true });
  });

  it("pending_update + delete → pending_delete supersedes", () => {
    const result = applyCrudTransition("pending_update", "delete");
    expect(result).toEqual({ newState: "pending_delete", hardDelete: false });
  });
});

describe("applyTaskCrudTransition", () => {
  it("clean synced task + edit → pending_update", () => {
    expect(applyTaskCrudTransition(null, "edit")).toEqual({
      newState: "pending_update",
      hardDelete: false,
      enqueueTombstone: false,
    });
  });

  it("pending_create task + edit → stays pending_create", () => {
    expect(applyTaskCrudTransition("pending_create", "edit")).toEqual({
      newState: "pending_create",
      hardDelete: false,
      enqueueTombstone: false,
    });
  });

  it("readonly_recurring task + edit → stays readonly_recurring", () => {
    expect(applyTaskCrudTransition("readonly_recurring", "edit")).toEqual({
      newState: "readonly_recurring",
      hardDelete: false,
      enqueueTombstone: false,
    });
  });

  it("pending_create task + delete → hardDelete without tombstone", () => {
    expect(applyTaskCrudTransition("pending_create", "delete")).toEqual({
      newState: null,
      hardDelete: true,
      enqueueTombstone: false,
    });
  });

  it("clean or pending_update task + delete → hardDelete with tombstone", () => {
    expect(applyTaskCrudTransition(null, "delete")).toEqual({
      newState: null,
      hardDelete: true,
      enqueueTombstone: true,
    });
    expect(applyTaskCrudTransition("pending_update", "delete")).toEqual({
      newState: null,
      hardDelete: true,
      enqueueTombstone: true,
    });
  });
});
