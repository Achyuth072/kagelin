import { Hono } from "hono";
import { apiError, readJsonBody, type RouteDeps } from "./shared";

export function createFocusRoutes(deps: RouteDeps): Hono {
  const { focusRepo, requireUser } = deps;
  const router = new Hono();

  router.get("/focus-logs", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const q = c.req.query();
    return c.json(
      focusRepo.listFocusLogs(auth.userId, {
        startIso: q.startIso ?? undefined,
        endIso: q.endIso ?? undefined,
        limit: q.limit ? Number(q.limit) : undefined,
        offset: q.offset ? Number(q.offset) : undefined,
        ascending: q.ascending === "true",
      }),
    );
  });

  router.get("/focus-logs/summary", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const startIso = c.req.query("startIso") ?? "1970-01-01T00:00:00.000Z";
    return c.json({
      hasFocusLog: focusRepo.hasFocusLog(auth.userId),
      count: focusRepo.countFocusLogsSince(auth.userId, startIso),
      totalSeconds: focusRepo.getFocusTotalSecondsSince(auth.userId, startIso),
    });
  });

  router.get("/focus-logs/stats", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const startIso = c.req.query("startIso") ?? "1970-01-01T00:00:00.000Z";
    const habitStartDate = c.req.query("habitStartDate") ?? undefined;
    return c.json({
      completedTaskTimestamps: focusRepo.listCompletedTaskTimestamps(
        auth.userId,
        startIso,
      ),
      statsTasks: focusRepo.listStatsTasks(auth.userId),
      statsHabitEntries: focusRepo.listStatsHabitEntries(
        auth.userId,
        habitStartDate,
      ),
      statsHabits: focusRepo.listStatsHabits(auth.userId),
    });
  });

  router.post("/focus-logs", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as Record<string, unknown>;
    return c.json({ data: focusRepo.createFocusLog(auth.userId, body) }, 201);
  });

  router.patch("/focus-logs/:id", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as Record<string, unknown>;
    const updated = focusRepo.updateFocusLog(
      auth.userId,
      c.req.param("id"),
      body,
    );
    if (!updated) return apiError(404, "NOT_FOUND", "Focus log not found");
    return c.json({ data: updated });
  });

  router.delete("/focus-logs/:id", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const deleted = focusRepo.deleteFocusLog(auth.userId, c.req.param("id"));
    if (!deleted) return apiError(404, "NOT_FOUND", "Focus log not found");
    return c.json({ ok: true });
  });

  router.get("/timer", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    return c.json({ data: focusRepo.getTimerState(auth.userId) });
  });

  router.put("/timer", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as Record<string, unknown>;
    return c.json({ data: focusRepo.upsertTimerState(auth.userId, body) });
  });

  router.patch("/timer", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as Record<string, unknown>;
    const updated = focusRepo.updateTimerState(auth.userId, body);
    if (!updated) return apiError(404, "NOT_FOUND", "Timer state not found");
    return c.json({ data: updated });
  });

  router.get("/timer/now", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    return c.json({ server_now_ms: Date.now() });
  });

  router.post("/timer/claim", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as {
      expectedEndsAt?: string;
      nextState?: Record<string, unknown>;
    };
    if (!body.expectedEndsAt) {
      return apiError(400, "BAD_REQUEST", "expectedEndsAt required");
    }
    const claimed = focusRepo.claimTimerCompletion(
      auth.userId,
      body.expectedEndsAt,
      body.nextState,
    );
    return c.json({ claimed });
  });

  return router;
}
