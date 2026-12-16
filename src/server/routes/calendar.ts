import { Hono } from "hono";
import {
  apiError,
  handleRepoMutationError,
  parseIfMatchHeader,
  readJsonBody,
  type RouteDeps,
} from "./shared";

export function createCalendarRoutes(deps: RouteDeps): Hono {
  const { calendarRepo, requireUser } = deps;
  const router = new Hono();

  router.get("/events", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const q = c.req.query();
    if (q.remoteCalendarId) {
      return c.json(
        calendarRepo.listEventsByRemoteCalendar(
          auth.userId,
          q.remoteCalendarId,
          {
            pendingOnly: q.pendingOnly === "true",
            limit: q.limit ? Number(q.limit) : undefined,
            offset: q.offset ? Number(q.offset) : undefined,
          },
        ),
      );
    }
    return c.json(
      calendarRepo.listEvents(auth.userId, {
        startIso: q.startIso ?? undefined,
        endIso: q.endIso ?? undefined,
        isArchived:
          q.isArchived === "true"
            ? true
            : q.isArchived === "false"
              ? false
              : undefined,
        limit: q.limit ? Number(q.limit) : undefined,
        offset: q.offset ? Number(q.offset) : undefined,
      }),
    );
  });

  router.get("/events/calendar-tasks", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    return c.json({ data: calendarRepo.listCalendarTasks(auth.userId) });
  });

  router.get("/events/ics-uids", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    return c.json({ data: calendarRepo.listIcsUids(auth.userId) });
  });

  router.get("/events/:id", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const event = calendarRepo.getEvent(auth.userId, c.req.param("id"));
    if (!event) return apiError(404, "NOT_FOUND", "Event not found");
    return c.json({ data: event });
  });

  router.post("/events", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as Record<string, unknown>;
    try {
      return c.json({ data: calendarRepo.createEvent(auth.userId, body) }, 201);
    } catch (err) {
      const res = handleRepoMutationError(err);
      if (res) return res;
      throw err;
    }
  });

  router.patch("/events/:id", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const expectedVersion = parseIfMatchHeader(c.req.header("if-match"));
    if (expectedVersion instanceof Response) return expectedVersion;
    const body = (await readJsonBody(c.req.raw)) as Record<string, unknown>;
    try {
      const updated = calendarRepo.updateEvent(
        auth.userId,
        c.req.param("id"),
        body,
        expectedVersion,
      );
      if (!updated) return apiError(404, "NOT_FOUND", "Event not found");
      return c.json({ data: updated });
    } catch (err) {
      const res = handleRepoMutationError(err);
      if (res) return res;
      throw err;
    }
  });

  router.delete("/events/:id", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    calendarRepo.deleteEvent(auth.userId, c.req.param("id"));
    return c.json({ ok: true });
  });

  router.get("/external-calendars", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const q = c.req.query();
    return c.json(
      calendarRepo.listExternalCalendars(auth.userId, {
        limit: q.limit ? Number(q.limit) : undefined,
        offset: q.offset ? Number(q.offset) : undefined,
      }),
    );
  });

  router.get("/external-calendars/first-bidirectional", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    return c.json({
      id: calendarRepo.findFirstBidirectionalCalendarId(auth.userId),
    });
  });

  router.post("/external-calendars", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as Record<string, unknown>;
    calendarRepo.upsertExternalCalendar(auth.userId, body);
    return c.json({ ok: true });
  });

  router.delete("/external-calendars/:id", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    calendarRepo.deleteExternalCalendar(auth.userId, c.req.param("id"));
    return c.json({ ok: true });
  });

  router.get("/external-calendars/:id", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const cal = calendarRepo.getExternalCalendar(
      auth.userId,
      c.req.param("id"),
    );
    return c.json(cal);
  });

  router.patch("/external-calendars/:id", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as Record<string, unknown>;
    calendarRepo.updateExternalCalendar(auth.userId, c.req.param("id"), body);
    return c.json({ ok: true });
  });

  router.post("/events/batch-upsert", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as {
      rows?: Record<string, unknown>[];
    };
    calendarRepo.batchUpsertEvents(auth.userId, body.rows ?? []);
    return c.json({ ok: true });
  });

  router.post("/events/:id/cas-clear-sync", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as {
      expectedUpdatedAt: string;
      updates: { remote_id?: string; etag?: string; sync_state: null };
    };
    const updated = calendarRepo.compareAndClearEventSyncState(
      auth.userId,
      c.req.param("id"),
      body.expectedUpdatedAt,
      body.updates,
    );
    return c.json({ updated });
  });

  return router;
}
