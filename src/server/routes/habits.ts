import { Hono } from "hono";
import {
  apiError,
  handleRepoMutationError,
  parseIfMatchHeader,
  readJsonBody,
  type RouteDeps,
} from "./shared";

export function createHabitRoutes(deps: RouteDeps): Hono {
  const { habitsRepo, requireUser } = deps;
  const router = new Hono();

  router.get("/habits", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const q = c.req.query();
    return c.json(
      habitsRepo.listHabits(auth.userId, {
        includeArchived: q.includeArchived === "true",
        ordered: q.ordered !== "false",
        limit: q.limit ? Number(q.limit) : undefined,
        offset: q.offset ? Number(q.offset) : undefined,
      }),
    );
  });

  router.get("/habits/max-sort-order", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    return c.json({ maxSortOrder: habitsRepo.getMaxSortOrder(auth.userId) });
  });

  router.post("/habits/reorder", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as {
      updates?: Array<{ id: string; sort_order: number }>;
    };
    habitsRepo.reorderHabits(auth.userId, body.updates ?? []);
    return c.json({ ok: true });
  });

  router.post("/habits/entry", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as {
      habitId?: string;
      date?: string;
      state?: string;
    };
    if (
      !body.habitId ||
      !body.date ||
      (body.state !== "done" &&
        body.state !== "skipped" &&
        body.state !== "skip")
    ) {
      return apiError(
        400,
        "BAD_REQUEST",
        "habitId, date, and valid state ('done' | 'skipped') required",
      );
    }
    const result = habitsRepo.recordHabitEntryAction(
      auth.userId,
      body.habitId,
      body.date,
      body.state,
    );
    if (result.outcome === "not_found") {
      return apiError(404, "NOT_FOUND", "Habit not found");
    }
    if (result.outcome === "measurable") {
      return apiError(
        400,
        "BAD_REQUEST",
        "done is not valid for measurable habits",
      );
    }
    return c.json({ success: true, data: result.entry });
  });

  router.post("/habits", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as Record<string, unknown>;
    try {
      return c.json({ data: habitsRepo.createHabit(auth.userId, body) }, 201);
    } catch (err) {
      const res = handleRepoMutationError(err);
      if (res) return res;
      throw err;
    }
  });

  router.patch("/habits/:id", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const expectedVersion = parseIfMatchHeader(c.req.header("if-match"));
    if (expectedVersion instanceof Response) return expectedVersion;
    const body = (await readJsonBody(c.req.raw)) as Record<string, unknown>;
    try {
      const updated = habitsRepo.updateHabit(
        auth.userId,
        c.req.param("id"),
        body,
        expectedVersion,
      );
      if (!updated) return apiError(404, "NOT_FOUND", "Habit not found");
      return c.json({ data: updated });
    } catch (err) {
      const res = handleRepoMutationError(err);
      if (res) return res;
      throw err;
    }
  });

  router.delete("/habits/:id", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    habitsRepo.deleteHabit(auth.userId, c.req.param("id"));
    return c.json({ ok: true });
  });

  router.get("/habit-entries", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const q = c.req.query();
    const habitIds =
      q.habitIds !== undefined
        ? q.habitIds
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined;
    return c.json(
      habitsRepo.listHabitEntries(auth.userId, habitIds, {
        limit: q.limit ? Number(q.limit) : undefined,
        offset: q.offset ? Number(q.offset) : undefined,
      }),
    );
  });

  router.post("/habit-entries/find-id", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as {
      habitId?: string;
      date?: string;
    };
    return c.json({
      id:
        body.habitId && body.date
          ? habitsRepo.findHabitEntryId(auth.userId, body.habitId, body.date)
          : null,
    });
  });

  router.post("/habit-entries/find-ids", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as {
      habitIds?: string[];
      dates?: string[];
    };
    return c.json({
      data: habitsRepo.findHabitEntryIds(
        auth.userId,
        body.habitIds ?? [],
        body.dates ?? [],
      ),
    });
  });

  router.post("/habit-entries", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as Record<string, unknown>;
    if (Array.isArray(body.inputs)) {
      if (body.mode === "insert") {
        habitsRepo.insertHabitEntries(
          auth.userId,
          body.inputs as Record<string, unknown>[],
        );
      } else {
        habitsRepo.upsertHabitEntries(
          auth.userId,
          body.inputs as Record<string, unknown>[],
        );
      }
      return c.json({ ok: true });
    }
    const entry = habitsRepo.upsertHabitEntry(auth.userId, body);
    return c.json({ data: entry });
  });

  router.post("/habit-entries/delete-rest", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as {
      habitIds?: string[];
      dates?: string[];
      restValue?: number;
    };
    habitsRepo.deleteRestHabitEntries(
      auth.userId,
      body.habitIds ?? [],
      body.dates ?? [],
      Number(body.restValue ?? -3),
    );
    return c.json({ ok: true });
  });

  router.delete("/habit-entries", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const habitId = c.req.query("habitId");
    const date = c.req.query("date");
    if (!habitId || !date) {
      return apiError(400, "BAD_REQUEST", "habitId and date required");
    }
    habitsRepo.deleteHabitEntry(auth.userId, habitId, date);
    return c.json({ ok: true });
  });

  router.get("/habit-imports", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const q = c.req.query();
    return c.json(
      habitsRepo.listHabitImports(auth.userId, {
        limit: q.limit ? Number(q.limit) : undefined,
        offset: q.offset ? Number(q.offset) : undefined,
      }),
    );
  });

  router.post("/habit-imports", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as Record<string, unknown>;
    habitsRepo.createHabitImport(auth.userId, body);
    return c.json({ ok: true }, 201);
  });

  router.delete("/habit-imports/:id", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    habitsRepo.deleteHabitImport(auth.userId, c.req.param("id"));
    return c.json({ ok: true });
  });

  return router;
}
