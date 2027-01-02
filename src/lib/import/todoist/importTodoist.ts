import { recordDiagnosticError } from "@/lib/errors/diagnostics";
import { parseTodoistCsv } from "./parser";
import { mapTodoistRowsToKagelin, type MappedTodoistTask } from "./mapper";
import {
  TODOIST_CSV_PREVIEW_KIND,
  type ParseTodoistResult,
  type TodoistRow,
} from "./types";
import {
  summarizeTasks,
  type ParentRedirect,
  type TodoistArchiveImportPreview,
} from "./plan";
import { taskMutations } from "@/lib/mutations/task";
import { projectMutations } from "@/lib/mutations/project";
import { persistImportSource } from "@/lib/mutations/importSource";
import type { ImportProgress } from "@/lib/import/progress";
import type { Task } from "@/lib/types/task";
import { randomUuid } from "@/lib/utils/uuid";

const GUEST_MODE_KEY = "kanso_guest_mode";

function detectGuestMode(): boolean {
  return (
    typeof window !== "undefined" &&
    localStorage.getItem(GUEST_MODE_KEY) === "true"
  );
}

// Raised when an import stops part-way, with what was already committed.
export class TodoistImportFailure extends Error {
  readonly importedCount: number;
  readonly createdProjectCount: number;

  constructor(
    message: string,
    importedCount: number,
    createdProjectCount: number,
  ) {
    super(message);
    this.name = "TodoistImportFailure";
    this.importedCount = importedCount;
    this.createdProjectCount = createdProjectCount;
  }
}

export interface TodoistImportPreview {
  kind: typeof TODOIST_CSV_PREVIEW_KIND;
  tasks: MappedTodoistTask[];
  totalTasks: number;
  rootTasksCount: number;
  subtasksCount: number;
  recurringCount: number;
  earliestDate: string | null;
  latestDate: string | null;
  rawSource: {
    meta: ParseTodoistResult["meta"];
    rows: TodoistRow[];
  };
}

export function prepareTodoistImport(
  csvContent: string,
  options?: { refDate?: Date },
): TodoistImportPreview {
  const parsed = parseTodoistCsv(csvContent);
  const mapped = mapTodoistRowsToKagelin(parsed.rows, options?.refDate);

  return {
    kind: TODOIST_CSV_PREVIEW_KIND,
    tasks: mapped.tasks,
    totalTasks: mapped.tasks.length,
    ...summarizeTasks(mapped.tasks),
    rawSource: {
      meta: parsed.meta,
      rows: parsed.rows,
    },
  };
}

function toCreateInput(
  task: MappedTodoistTask,
  projectId: string | undefined,
  parentId: string | undefined,
  clientId: string,
) {
  return {
    content: task.content,
    description: task.description ?? undefined,
    priority: task.priority,
    due_date: task.dueDate ?? undefined,
    do_date: task.doDate ?? undefined,
    recurrence: task.recurrence,
    project_id: projectId,
    parent_id: parentId,
    _clientId: clientId,
  };
}

// A skipped parent's subtasks follow the redirect to the task with its title.
function resolveParentId(
  tempParentId: string | null,
  rootIdByTempId: Map<string, string>,
  parentRedirects: Record<string, ParentRedirect>,
): string | undefined {
  let current = tempParentId;
  const visited = new Set<string>();

  while (current && !visited.has(current)) {
    visited.add(current);

    const direct = rootIdByTempId.get(current);
    if (direct) return direct;

    const redirect = parentRedirects[current];
    if (!redirect) return undefined;
    if (redirect.kind === "existing") return redirect.taskId;
    current = redirect.tempId;
  }

  return undefined;
}

// Roots first, then their subtasks; every id is kept so a failure can undo it.
async function createMappedTasks(
  tasks: MappedTodoistTask[],
  projectId: string | undefined,
  parentRedirects: Record<string, ParentRedirect>,
  createdTaskIds: string[],
  totalTasks: number,
  onProgress?: (progress: ImportProgress) => void,
): Promise<Task[]> {
  const roots = tasks.filter((task) => !task.tempParentId);
  const subtasks = tasks.filter((task) => task.tempParentId);

  // Client-generated ids keep the mapping to the source rows.
  const rootClientIds = roots.map(() => randomUuid());
  onProgress?.({
    phase: "Importing tasks",
    done: createdTaskIds.length,
    total: totalTasks,
  });
  const createdRoots = await taskMutations.createMany(
    roots.map((task, index) =>
      toCreateInput(task, projectId, undefined, rootClientIds[index]),
    ),
  );
  createdRoots.forEach((task) => createdTaskIds.push(task.id));
  onProgress?.({
    phase: "Importing tasks",
    done: createdTaskIds.length,
    total: totalTasks,
  });

  const rootIdByTempId = new Map<string, string>();
  roots.forEach((task, index) => {
    rootIdByTempId.set(task.tempId, rootClientIds[index]);
  });

  if (subtasks.length === 0) return createdRoots;

  onProgress?.({
    phase: "Importing steps",
    done: createdTaskIds.length,
    total: totalTasks,
  });
  const createdSubtasks = await taskMutations.createMany(
    subtasks.map((task) =>
      toCreateInput(
        task,
        projectId,
        resolveParentId(task.tempParentId, rootIdByTempId, parentRedirects),
        randomUuid(),
      ),
    ),
  );
  createdSubtasks.forEach((task) => createdTaskIds.push(task.id));
  onProgress?.({
    phase: "Importing steps",
    done: createdTaskIds.length,
    total: totalTasks,
  });

  return [...createdRoots, ...createdSubtasks];
}

// Undoes what this import wrote, so a failure leaves the workspace as it was.
async function rollbackImport(
  taskIds: string[],
  projectIds: string[],
): Promise<boolean> {
  try {
    // Tasks first: deleting a project nulls out its tasks' project_id.
    await taskMutations.deleteMany(taskIds);
    await projectMutations.deleteMany(projectIds);
    return true;
  } catch (rollbackError) {
    void recordDiagnosticError(rollbackError);
    return false;
  }
}

// ADR 0006 captures before the import, and a capture failure never blocks it.
function captureRawSource(
  rawSource: unknown,
  fileName: string | null,
  isGuest: boolean,
): void {
  void persistImportSource(
    { source_app: "todoist", file_name: fileName, raw: rawSource },
    { isGuest },
  ).catch((error) => recordDiagnosticError(error));
}

export interface ExecuteTodoistImportOptions {
  projectId?: string | null;
  fileName?: string;
  isGuest?: boolean;
  onProgress?: (progress: ImportProgress) => void;
}

export async function executeTodoistImport(
  preview: TodoistImportPreview,
  options: ExecuteTodoistImportOptions = {},
): Promise<{ importedCount: number }> {
  const isGuest = options.isGuest ?? detectGuestMode();

  captureRawSource(preview.rawSource, options.fileName ?? null, isGuest);

  const createdTaskIds: string[] = [];
  try {
    const created = await createMappedTasks(
      preview.tasks,
      options.projectId || undefined,
      {},
      createdTaskIds,
      preview.tasks.length,
      options.onProgress,
    );
    return { importedCount: created.length };
  } catch (error) {
    const rolledBack = await rollbackImport(createdTaskIds, []);
    const detail = error instanceof Error ? error.message : String(error);
    throw new TodoistImportFailure(
      rolledBack
        ? `Import failed and was rolled back: ${detail}`
        : `Import stopped after ${createdTaskIds.length} task(s) were created: ${detail}`,
      createdTaskIds.length,
      0,
    );
  }
}

export interface ExecuteTodoistArchiveOptions {
  isGuest: boolean;
  fileName?: string;
  onProgress?: (progress: ImportProgress) => void;
}

export async function executeTodoistArchiveImport(
  preview: TodoistArchiveImportPreview,
  options: ExecuteTodoistArchiveOptions,
): Promise<{ importedCount: number; createdProjectCount: number }> {
  captureRawSource(
    preview.rawSource,
    options.fileName ?? null,
    options.isGuest,
  );

  const createdTaskIds: string[] = [];
  const createdProjectIds: string[] = [];
  const totalTasks = preview.projects.reduce(
    (sum, project) => sum + project.tasks.length,
    0,
  );
  let importedCount = 0;
  let createdProjectCount = 0;

  try {
    for (const project of preview.projects) {
      if (project.tasks.length === 0) continue;

      let projectId: string | undefined;
      if (project.isInbox) {
        projectId = undefined;
      } else if (project.status === "merged" && project.existingProjectId) {
        projectId = project.existingProjectId;
      } else {
        options.onProgress?.({
          phase: "Creating projects",
          done: createdTaskIds.length,
          total: totalTasks,
        });
        const created = await projectMutations.create({
          name: project.name,
          color: project.color,
          viewStyle: project.viewStyle,
          _clientId: project.clientId ?? randomUuid(),
        });
        projectId = created.id;
        createdProjectIds.push(created.id);
        createdProjectCount++;
      }

      const created = await createMappedTasks(
        project.tasks,
        projectId,
        project.parentRedirects,
        createdTaskIds,
        totalTasks,
        options.onProgress,
      );
      importedCount += created.length;
    }
  } catch (error) {
    const rolledBack = await rollbackImport(createdTaskIds, createdProjectIds);
    const detail = error instanceof Error ? error.message : String(error);
    throw new TodoistImportFailure(
      rolledBack
        ? `Import failed and was rolled back: ${detail}`
        : `Import stopped after ${createdTaskIds.length} task(s) were created: ${detail}`,
      createdTaskIds.length,
      createdProjectCount,
    );
  }

  return { importedCount, createdProjectCount };
}
