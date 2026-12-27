import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  handleNotificationClick,
  type NotificationClickDeps,
  type NotificationData,
  TASKS_UPDATED,
} from "@/lib/sw/notificationClickHandler";
import { HABIT_ENTRY_UPDATED } from "@/lib/habit-links";

function makeDeps(
  overrides?: Partial<NotificationClickDeps>,
): NotificationClickDeps {
  const mockFetch = vi.fn();
  const mockPostMessage = vi.fn();
  const mockDisplayNotification = vi.fn().mockResolvedValue(undefined);
  const mockOpenWindow = vi.fn().mockResolvedValue(null);
  const mockFocus = vi.fn().mockResolvedValue(undefined);

  const mockClients = {
    matchAll: vi.fn().mockResolvedValue([
      {
        url: "http://localhost/habits",
        postMessage: mockPostMessage,
        focus: mockFocus,
      },
    ]),
  } as unknown as Clients;

  return {
    fetch: mockFetch,
    clients: mockClients,
    displayNotification: mockDisplayNotification,
    registration: {} as ServiceWorkerRegistration,
    openWindow: mockOpenWindow,
    ...overrides,
  };
}

const habitData: NotificationData = {
  habitId: "habit-uuid-123",
  date: "2026-09-26",
  habitKind: "boolean",
  url: "/habits",
};

describe("handleNotificationClick — Done/Skip actions", () => {
  beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("posts the payload date (never the device clock) for Done", async () => {
    const deps = makeDeps();
    vi.mocked(deps.fetch).mockResolvedValue({ ok: true } as Response);

    await handleNotificationClick("done", habitData, "habit-tag", deps);

    expect(deps.fetch).toHaveBeenCalledWith(
      "/api/habits/entry",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          habitId: "habit-uuid-123",
          date: "2026-09-26",
          state: "done",
        }),
      }),
    );
  });

  it("calls fetch unbound, as the platform fetch requires", async () => {
    const calls: unknown[] = [];
    const deps = makeDeps({
      fetch: function (this: unknown) {
        calls.push(this);
        if (this !== undefined) throw new TypeError("Illegal invocation");
        return Promise.resolve({ ok: true } as Response);
      } as typeof globalThis.fetch,
    });

    await handleNotificationClick("done", habitData, "habit-tag", deps);

    expect(calls).toEqual([undefined]);
    expect(deps.displayNotification).not.toHaveBeenCalled();
  });

  it("posts skipped state for Skip", async () => {
    const deps = makeDeps();
    vi.mocked(deps.fetch).mockResolvedValue({ ok: true } as Response);

    await handleNotificationClick("skip", habitData, "habit-tag", deps);

    expect(deps.fetch).toHaveBeenCalledWith(
      "/api/habits/entry",
      expect.objectContaining({
        body: JSON.stringify({
          habitId: "habit-uuid-123",
          date: "2026-09-26",
          state: "skipped",
        }),
      }),
    );
  });

  it("messages all open windows on a successful POST", async () => {
    const deps = makeDeps();
    vi.mocked(deps.fetch).mockResolvedValue({ ok: true } as Response);

    await handleNotificationClick("done", habitData, "habit-tag", deps);

    expect(deps.clients.matchAll).toHaveBeenCalledWith({
      type: "window",
      includeUncontrolled: true,
    });
    const client = (
      await (deps.clients.matchAll as ReturnType<typeof vi.fn>).mock.results[0]
        .value
    )[0];
    expect(client.postMessage).toHaveBeenCalledWith({
      type: HABIT_ENTRY_UPDATED,
    });
  });

  it("shows a same-tag failure notification on network error", async () => {
    const deps = makeDeps();
    vi.mocked(deps.fetch).mockRejectedValue(new Error("offline"));

    await handleNotificationClick("done", habitData, "habit-tag", deps);

    expect(deps.displayNotification).toHaveBeenCalledWith(
      deps.registration,
      expect.any(String),
      expect.objectContaining({
        tag: "habit-tag",
        data: expect.objectContaining({ url: "/habits?habit=habit-uuid-123" }),
      }),
    );
  });

  it("shows a failure notification on a non-2xx response", async () => {
    const deps = makeDeps();
    vi.mocked(deps.fetch).mockResolvedValue({
      ok: false,
      status: 401,
    } as Response);

    await handleNotificationClick("done", habitData, "habit-tag", deps);

    expect(deps.displayNotification).toHaveBeenCalledWith(
      deps.registration,
      expect.any(String),
      expect.objectContaining({ tag: "habit-tag" }),
    );
    expect(deps.clients.matchAll).not.toHaveBeenCalled();
  });
});

describe("handleNotificationClick — body tap", () => {
  it("focuses an open window already at the habit URL", async () => {
    const mockFocus = vi.fn().mockResolvedValue(undefined);
    const mockNavigate = vi.fn().mockResolvedValue(null);
    const deps = makeDeps({
      clients: {
        matchAll: vi.fn().mockResolvedValue([
          {
            url: "http://localhost/habits?habit=habit-uuid-123",
            focus: mockFocus,
            navigate: mockNavigate,
          },
        ]),
      } as unknown as Clients,
    });

    await handleNotificationClick("", habitData, undefined, deps);

    expect(mockFocus).toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it("navigates an open window elsewhere to the habit", async () => {
    const mockFocus = vi.fn().mockResolvedValue(undefined);
    const mockNavigate = vi.fn().mockResolvedValue(null);
    const deps = makeDeps({
      clients: {
        matchAll: vi.fn().mockResolvedValue([
          {
            url: "http://localhost/habits",
            focus: mockFocus,
            navigate: mockNavigate,
          },
        ]),
      } as unknown as Clients,
    });

    await handleNotificationClick("", habitData, undefined, deps);

    expect(mockNavigate).toHaveBeenCalledWith("/habits?habit=habit-uuid-123");
    expect(mockFocus).toHaveBeenCalled();
  });

  it("opens a new window at the habit when no open client exists", async () => {
    const deps = makeDeps({
      clients: {
        matchAll: vi.fn().mockResolvedValue([]),
      } as unknown as Clients,
    });

    await handleNotificationClick("", habitData, undefined, deps);

    expect(deps.openWindow).toHaveBeenCalledWith(
      "/habits?habit=habit-uuid-123",
    );
  });

  it("uses the payload URL for notifications without a habit", async () => {
    const deps = makeDeps({
      clients: {
        matchAll: vi.fn().mockResolvedValue([]),
      } as unknown as Clients,
    });

    await handleNotificationClick("", { url: "/tasks" }, undefined, deps);

    expect(deps.openWindow).toHaveBeenCalledWith("/tasks");
  });

  it("opens Home for notifications without any data", async () => {
    const deps = makeDeps({
      clients: {
        matchAll: vi.fn().mockResolvedValue([]),
      } as unknown as Clients,
    });

    await handleNotificationClick("", undefined, undefined, deps);

    expect(deps.openWindow).toHaveBeenCalledWith("/");
  });

  it("rejects protocol-relative, backslash, and control-char redirect URLs", async () => {
    for (const bad of [
      "//evil.example.com",
      "/\\evil.example.com",
      "https://evil.example.com",
      "/tasks\nSet-Cookie: a=b",
    ]) {
      const deps = makeDeps({
        clients: {
          matchAll: vi.fn().mockResolvedValue([]),
        } as unknown as Clients,
      });

      await handleNotificationClick("", { url: bad }, undefined, deps);

      expect(deps.openWindow).toHaveBeenCalledWith("/");
    }
  });

  it("waits for the new window to open before resolving", async () => {
    let opened = false;
    const deps = makeDeps({
      clients: {
        matchAll: vi.fn().mockResolvedValue([]),
      } as unknown as Clients,
      openWindow: () =>
        new Promise((resolve) =>
          setTimeout(() => {
            opened = true;
            resolve(null);
          }, 0),
        ),
    });

    await handleNotificationClick("", habitData, undefined, deps);

    expect(opened).toBe(true);
  });
});

describe("handleNotificationClick — task and event actions", () => {
  const taskData: NotificationData = {
    taskId: "task-uuid-1",
    reminderType: "due_date",
    url: "/",
  };
  const eventData: NotificationData = {
    eventId: "event-uuid-1",
    reminderType: "event_reminder",
    url: "/calendar",
  };

  beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("completes the task for Done", async () => {
    const deps = makeDeps();
    vi.mocked(deps.fetch).mockResolvedValue({ ok: true } as Response);

    await handleNotificationClick("done", taskData, "task-tag", deps);

    expect(deps.fetch).toHaveBeenCalledWith(
      "/api/tasks/complete",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ taskId: "task-uuid-1" }),
      }),
    );
  });

  it("tells open windows to refresh tasks after Done", async () => {
    const deps = makeDeps();
    vi.mocked(deps.fetch).mockResolvedValue({ ok: true } as Response);

    await handleNotificationClick("done", taskData, "task-tag", deps);

    const client = (
      await (deps.clients.matchAll as ReturnType<typeof vi.fn>).mock.results[0]
        .value
    )[0];
    expect(client.postMessage).toHaveBeenCalledWith({ type: TASKS_UPDATED });
  });

  it("snoozes a task reminder by its type and task id", async () => {
    const deps = makeDeps();
    vi.mocked(deps.fetch).mockResolvedValue({ ok: true } as Response);

    await handleNotificationClick("snooze", taskData, "task-tag", deps);

    expect(deps.fetch).toHaveBeenCalledWith(
      "/api/notifications/snooze",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          type: "due_date",
          referenceId: "task-uuid-1",
        }),
      }),
    );
    expect(deps.clients.matchAll).not.toHaveBeenCalled();
  });

  it("snoozes an event reminder by its type and event id", async () => {
    const deps = makeDeps();
    vi.mocked(deps.fetch).mockResolvedValue({ ok: true } as Response);

    await handleNotificationClick("snooze", eventData, "event-tag", deps);

    expect(deps.fetch).toHaveBeenCalledWith(
      "/api/notifications/snooze",
      expect.objectContaining({
        body: JSON.stringify({
          type: "event_reminder",
          referenceId: "event-uuid-1",
        }),
      }),
    );
  });

  it("shows a same-tag failure notification that opens the item URL", async () => {
    const deps = makeDeps();
    vi.mocked(deps.fetch).mockResolvedValue({
      ok: false,
      status: 500,
    } as Response);

    await handleNotificationClick("snooze", eventData, "event-tag", deps);

    expect(deps.displayNotification).toHaveBeenCalledWith(
      deps.registration,
      expect.any(String),
      expect.objectContaining({
        tag: "event-tag",
        data: expect.objectContaining({ url: "/calendar" }),
      }),
    );
  });

  it("opens the app instead when an action has no item to act on", async () => {
    const deps = makeDeps();

    await handleNotificationClick("done", { url: "/" }, "task-tag", deps);

    expect(deps.fetch).not.toHaveBeenCalled();
  });
});
