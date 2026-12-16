import { Hono } from "hono";
import {
  apiError,
  handleRepoMutationError,
  parseIfMatchHeader,
  readJsonBody,
  type RouteDeps,
} from "./shared";

export function createTaskRoutes(deps: RouteDeps): Hono {
  const { tasksRepo, requireUser } = deps;
  const router = new Hono();

  router.get("/projects", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const isArchivedParam = c.req.query("isArchived");
    const isArchived =
      isArchivedParam === "true"
        ? true
        : isArchivedParam === "false"
          ? false
          : undefined;
    const data = tasksRepo.listProjects(auth.userId, { isArchived });
    return c.json({ data, total: data.length });
  });

  router.get("/projects/inbox", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    return c.json({ data: tasksRepo.getInboxProject(auth.userId) });
  });

  router.get("/projects/:id", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const project = tasksRepo.getProject(auth.userId, c.req.param("id"));
    if (!project) return apiError(404, "NOT_FOUND", "Project not found");
    return c.json({ data: project });
  });

  router.post("/projects", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as Record<string, unknown>;
    try {
      const project = tasksRepo.createProject(auth.userId, body);
      return c.json({ data: project }, 201);
    } catch (err) {
      const res = handleRepoMutationError(err);
      if (res) return res;
      throw err;
    }
  });

  router.post("/projects/batch-delete", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as { ids?: string[] };
    tasksRepo.deleteProjects(auth.userId, body.ids ?? []);
    return c.json({ ok: true });
  });

  router.patch("/projects/:id", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const expectedVersion = parseIfMatchHeader(c.req.header("if-match"));
    if (expectedVersion instanceof Response) return expectedVersion;
    const body = (await readJsonBody(c.req.raw)) as Record<string, unknown>;
    try {
      const updated = tasksRepo.updateProject(
        auth.userId,
        c.req.param("id"),
        body,
        expectedVersion,
      );
      if (!updated) return apiError(404, "NOT_FOUND", "Project not found");
      return c.json({ data: updated });
    } catch (err) {
      const res = handleRepoMutationError(err);
      if (res) return res;
      throw err;
    }
  });

  router.delete("/projects/:id", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    tasksRepo.deleteProject(auth.userId, c.req.param("id"));
    return c.json({ ok: true });
  });

  router.get("/tasks", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;

    const q = c.req.query();
    if (q.remoteCalendarId) {
      const limit = q.limit ? Number(q.limit) : undefined;
      const offset = q.offset ? Number(q.offset) : 0;
      const { items, hasMore } = tasksRepo.listTasksByRemoteCalendar(
        auth.userId,
        q.remoteCalendarId,
        {
          pendingOnly: q.pendingOnly === "true",
          limit,
          offset,
        },
      );
      return c.json({
        data: items,
        total: hasMore ? offset + items.length + 1 : offset + items.length,
      });
    }
    const focusStart = q.focusStart;
    const focusEnd = q.focusEnd;

    const result = tasksRepo.listTasks(auth.userId, {
      projectId: q.projectId ?? undefined,
      filter: q.filter ?? undefined,
      showCompleted:
        q.showCompleted === "false"
          ? false
          : q.showCompleted === "true"
            ? true
            : undefined,
      includeSubtasks:
        q.includeSubtasks === "false"
          ? false
          : q.includeSubtasks === "true"
            ? true
            : undefined,
      seriesId: q.seriesId ?? undefined,
      focusPicker:
        focusStart && focusEnd
          ? { startISO: focusStart, endISO: focusEnd }
          : undefined,
      limit: q.limit ? Number(q.limit) : undefined,
      offset: q.offset ? Number(q.offset) : undefined,
    });
    return c.json(result);
  });

  router.get("/tasks/subtask-summaries", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    return c.json({ data: tasksRepo.listSubtaskSummaries(auth.userId) });
  });

  router.get("/tasks/pending-deletes", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const calendarId = c.req.query("remoteCalendarId");
    if (!calendarId) {
      return apiError(400, "BAD_REQUEST", "remoteCalendarId required");
    }
    return c.json({
      items: tasksRepo.listPendingDeletes(auth.userId, calendarId),
    });
  });

  router.post("/tasks/pending-deletes", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as {
      rows?: Array<{
        remote_calendar_id: string;
        remote_id: string;
        etag: string | null;
      }>;
    };
    tasksRepo.enqueuePendingDeletes(auth.userId, body.rows ?? []);
    return c.json({ ok: true });
  });

  router.delete("/tasks/pending-deletes/:id", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    tasksRepo.removePendingDelete(auth.userId, c.req.param("id"));
    return c.json({ ok: true });
  });

  router.post("/tasks/batch-upsert", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as {
      rows?: Record<string, unknown>[];
    };
    tasksRepo.batchUpsertSyncedTasks(auth.userId, body.rows ?? []);
    return c.json({ ok: true });
  });

  router.post("/tasks/:id/cas-clear-sync", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as {
      expectedUpdatedAt: string;
      updates: { remote_id?: string; etag?: string; sync_state: null };
    };
    const updated = tasksRepo.compareAndClearTaskSyncState(
      auth.userId,
      c.req.param("id"),
      body.expectedUpdatedAt,
      body.updates,
    );
    return c.json({ updated });
  });

  router.post("/tasks/unlink-project/:projectId", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    tasksRepo.unlinkProjectTasks(auth.userId, c.req.param("projectId"));
    return c.json({ ok: true });
  });

  router.get("/tasks/max-day-order", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    return c.json({ maxDayOrder: tasksRepo.getMaxDayOrder(auth.userId) });
  });

  router.get("/tasks/recurring-duplicates", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const projectId = c.req.query("projectId") ?? null;
    const dueDateIso = c.req.query("dueDateIso") ?? "";
    const resolvedProjectId = projectId === "null" ? null : projectId;
    return c.json({
      data: tasksRepo.findOpenRecurringDuplicates(
        auth.userId,
        resolvedProjectId,
        dueDateIso,
      ),
    });
  });

  router.post("/tasks/batch", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as {
      tasks?: Record<string, unknown>[];
    };
    try {
      const created = tasksRepo.createTasks(auth.userId, body.tasks ?? []);
      return c.json({ data: created }, 201);
    } catch (err) {
      const res = handleRepoMutationError(err);
      if (res) return res;
      throw err;
    }
  });

  router.post("/tasks/batch-update", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as {
      ids?: string[];
      updates?: Record<string, unknown>;
    };
    tasksRepo.updateTasks(auth.userId, body.ids ?? [], body.updates ?? {});
    return c.json({ ok: true });
  });

  router.post("/tasks/batch-delete", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as { ids?: string[] };
    tasksRepo.deleteTasks(auth.userId, body.ids ?? []);
    return c.json({ ok: true });
  });

  router.post("/tasks/move-to-inbox", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as { projectId?: string };
    if (!body.projectId) {
      return apiError(400, "BAD_REQUEST", "projectId required");
    }
    tasksRepo.moveTasksToInbox(auth.userId, body.projectId);
    return c.json({ ok: true });
  });

  router.post("/tasks/complete", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as { taskId?: string };
    if (!body.taskId) {
      return apiError(400, "BAD_REQUEST", "taskId required");
    }
    const updated = tasksRepo.completeTaskFromNotification(
      auth.userId,
      body.taskId,
    );
    if (!updated) return apiError(404, "NOT_FOUND", "Task not found");
    return c.json({ data: updated });
  });

  router.delete("/tasks/by-project/:projectId", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    tasksRepo.deleteTasksForProject(auth.userId, c.req.param("projectId"));
    return c.json({ ok: true });
  });

  router.delete("/tasks/completed", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    tasksRepo.deleteCompletedTasks(auth.userId);
    return c.json({ ok: true });
  });

  router.get("/tasks/:id", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const task = tasksRepo.getTask(auth.userId, c.req.param("id"));
    if (!task) return apiError(404, "NOT_FOUND", "Task not found");
    return c.json({ data: task });
  });

  router.get("/tasks/:id/subtasks", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const ordered = c.req.query("ordered") === "true";
    return c.json({
      data: tasksRepo.listSubtasks(auth.userId, c.req.param("id"), {
        ordered,
      }),
    });
  });

  router.post("/tasks", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as Record<string, unknown>;
    try {
      const created = tasksRepo.createTask(auth.userId, body);
      return c.json({ data: created }, 201);
    } catch (err) {
      const res = handleRepoMutationError(err);
      if (res) return res;
      throw err;
    }
  });

  router.patch("/tasks/:id", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const expectedVersion = parseIfMatchHeader(c.req.header("if-match"));
    if (expectedVersion instanceof Response) return expectedVersion;
    const body = (await readJsonBody(c.req.raw)) as Record<string, unknown>;
    try {
      const updated = tasksRepo.updateTask(
        auth.userId,
        c.req.param("id"),
        body,
        expectedVersion,
      );
      if (!updated) return apiError(404, "NOT_FOUND", "Task not found");
      return c.json({ data: updated });
    } catch (err) {
      const res = handleRepoMutationError(err);
      if (res) return res;
      throw err;
    }
  });

  router.delete("/tasks/:id", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    tasksRepo.deleteTask(auth.userId, c.req.param("id"));
    return c.json({ ok: true });
  });

  router.get("/labels", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const q = c.req.query();
    return c.json(
      tasksRepo.listLabels(auth.userId, {
        limit: q.limit ? Number(q.limit) : undefined,
        offset: q.offset ? Number(q.offset) : undefined,
      }),
    );
  });

  router.post("/labels", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as Record<string, unknown>;
    return c.json({ data: tasksRepo.createLabel(auth.userId, body) }, 201);
  });

  router.patch("/labels/:id", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as Record<string, unknown>;
    const updated = tasksRepo.updateLabel(auth.userId, c.req.param("id"), body);
    if (!updated) return apiError(404, "NOT_FOUND", "Label not found");
    return c.json({ data: updated });
  });

  router.delete("/labels/:id", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    tasksRepo.deleteLabel(auth.userId, c.req.param("id"));
    return c.json({ ok: true });
  });

  router.get("/task-labels", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const q = c.req.query();
    return c.json(
      tasksRepo.listTaskLabels(auth.userId, {
        limit: q.limit ? Number(q.limit) : undefined,
        offset: q.offset ? Number(q.offset) : undefined,
      }),
    );
  });

  router.post("/task-labels", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as {
      rows?: Array<{ task_id: string; label_id: string }>;
    };
    tasksRepo.upsertTaskLabels(auth.userId, body.rows ?? []);
    return c.json({ ok: true });
  });

  router.delete("/task-labels", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    let taskId = c.req.query("taskId") ?? c.req.query("task_id");
    let labelId = c.req.query("labelId") ?? c.req.query("label_id");
    if (!taskId && c.req.raw.headers.get("content-type")?.includes("json")) {
      const body = (await readJsonBody(c.req.raw)) as {
        task_id?: string;
        label_id?: string;
        taskId?: string;
        labelId?: string;
      };
      taskId = body.task_id ?? body.taskId;
      labelId = body.label_id ?? body.labelId;
    }
    if (!taskId) {
      return apiError(400, "BAD_REQUEST", "taskId required");
    }
    if (labelId) {
      tasksRepo.deleteTaskLabel(auth.userId, taskId, labelId);
    } else {
      tasksRepo.deleteTaskLabelsForTask(auth.userId, taskId);
    }
    return c.json({ ok: true });
  });

  router.delete("/task-labels/:taskId", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const labelId = c.req.query("labelId") ?? c.req.query("label_id");
    if (labelId) {
      tasksRepo.deleteTaskLabel(auth.userId, c.req.param("taskId"), labelId);
    } else {
      tasksRepo.deleteTaskLabelsForTask(auth.userId, c.req.param("taskId"));
    }
    return c.json({ ok: true });
  });

  return router;
}
