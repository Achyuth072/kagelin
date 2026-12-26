import fs from "node:fs";
import path from "node:path";
import sqlite, { DatabaseSync } from "node:sqlite";

const CHECKPOINT_INTERVAL_MS = 15 * 60 * 1000;
const MAX_PRE_MIGRATE_BACKUPS = 3;

export interface OpenDatabaseOptions {
  dbPath?: string;
  migrationsDir?: string;
  backupDir?: string;
  skipCheckpointTimer?: boolean;
}

export interface KagelinDatabase {
  db: DatabaseSync;
  dbPath: string;
  backupDir: string;
  walMode: string;
  close: () => void;
}

function resolveDefaultMigrationsDir(): string {
  const candidates = [
    process.env.KAGELIN_MIGRATIONS_DIR,
    path.resolve(import.meta.dirname, "migrations"),
    path.resolve(process.cwd(), "dist-server/migrations"),
    path.resolve(process.cwd(), "src/server/db/migrations"),
  ].filter((p): p is string => Boolean(p));

  for (const dir of candidates) {
    if (fs.existsSync(dir)) return dir;
  }
  return (
    candidates[0] ?? path.resolve(process.cwd(), "src/server/db/migrations")
  );
}

function parseMigrationFilename(
  filename: string,
): { version: number; name: string } | null {
  const match = /^(\d+)_(.+)\.sql$/.exec(filename);
  if (!match) return null;
  return {
    version: Number(match[1]),
    name: match[2],
  };
}

function pruneOldBackups(backupDir: string, keep: number): void {
  if (!fs.existsSync(backupDir)) return;
  const files = fs
    .readdirSync(backupDir)
    .filter((f) => /^pre-migrate-v\d+\.db$/.test(f))
    .map((f) => ({
      name: f,
      version: Number(/^pre-migrate-v(\d+)\.db$/.exec(f)?.[1] ?? 0),
    }))
    .sort((a, b) => b.version - a.version);

  for (const stale of files.slice(keep)) {
    fs.rmSync(path.join(backupDir, stale.name), { force: true });
  }
}

function assertSufficientDiskSpace(dbPath: string, backupDir: string): void {
  if (!fs.existsSync(dbPath)) return;
  const dbSize = fs.statSync(dbPath).size;
  if (dbSize === 0) return;

  const stats = fs.statfsSync(backupDir);
  const availableBytes = Number(stats.bavail) * Number(stats.bsize);
  if (availableBytes < dbSize * 2) {
    throw new Error(
      `Insufficient disk space for pre-migration SQLite backup: need ${dbSize * 2} bytes, have ${availableBytes}`,
    );
  }
}

export async function runMigrations(
  db: DatabaseSync,
  options: {
    dbPath: string;
    migrationsDir?: string;
    backupDir?: string;
  },
): Promise<number[]> {
  const migrationsDir = options.migrationsDir ?? resolveDefaultMigrationsDir();
  if (!fs.existsSync(migrationsDir)) {
    throw new Error(`Migrations directory not found: ${migrationsDir}`);
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const appliedRows = db
    .prepare("SELECT version FROM schema_migrations")
    .all() as Array<{ version: number }>;
  const appliedVersions = new Set(appliedRows.map((r) => r.version));

  const pending = fs
    .readdirSync(migrationsDir)
    .map((file) => {
      const parsed = parseMigrationFilename(file);
      return parsed ? { ...parsed, file } : null;
    })
    .filter(
      (m): m is { version: number; name: string; file: string } =>
        m !== null && !appliedVersions.has(m.version),
    )
    .sort((a, b) => a.version - b.version);

  if (pending.length === 0) {
    return [];
  }

  const isFileDb =
    options.dbPath !== ":memory:" &&
    !options.dbPath.startsWith("file::memory:");

  if (isFileDb && fs.existsSync(options.dbPath)) {
    const dbSize = fs.statSync(options.dbPath).size;
    if (dbSize > 0) {
      const backupDir =
        options.backupDir ?? path.join(path.dirname(options.dbPath), "backups");
      fs.mkdirSync(backupDir, { recursive: true, mode: 0o700 });
      assertSufficientDiskSpace(options.dbPath, backupDir);
      const targetVersion = pending[0].version;
      const snapshotPath = path.join(
        backupDir,
        `pre-migrate-v${targetVersion}.db`,
      );
      await sqlite.backup(db, snapshotPath, { rate: 100 });
      try {
        fs.chmodSync(snapshotPath, 0o600);
      } catch {
        // Ignore on filesystems without POSIX chmod support.
      }
      pruneOldBackups(backupDir, MAX_PRE_MIGRATE_BACKUPS);
    }
  }

  const applied: number[] = [];
  const insertMigration = db.prepare(
    "INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)",
  );

  for (const migration of pending) {
    const sql = fs.readFileSync(
      path.join(migrationsDir, migration.file),
      "utf8",
    );
    db.exec("BEGIN EXCLUSIVE");
    try {
      db.exec(sql);
      insertMigration.run(
        migration.version,
        migration.name,
        new Date().toISOString(),
      );
      db.exec("COMMIT");
      applied.push(migration.version);
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  return applied;
}

export async function openDatabase(
  options: OpenDatabaseOptions = {},
): Promise<KagelinDatabase> {
  const dbPath =
    options.dbPath ?? process.env.KAGELIN_DB_PATH ?? "/data/kagelin.db";
  const isFileDb = dbPath !== ":memory:" && !dbPath.startsWith("file::memory:");

  const backupDir =
    options.backupDir ??
    (isFileDb
      ? path.join(path.dirname(dbPath), "backups")
      : path.join(process.cwd(), ".tmp-backups"));

  if (isFileDb) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  if (isFileDb) {
    try {
      fs.chmodSync(dbPath, 0o600);
    } catch {
      // Ignore on filesystems without POSIX chmod support.
    }
  }
  const journalRow = db.prepare("PRAGMA journal_mode = WAL").get() as
    { journal_mode?: string } | undefined;
  const walMode = journalRow?.journal_mode ?? "unknown";
  db.exec("PRAGMA synchronous = NORMAL");
  db.exec("PRAGMA busy_timeout = 5000");
  db.exec("PRAGMA foreign_keys = ON");
  db.exec("PRAGMA cache_size = -8000");

  await runMigrations(db, {
    dbPath,
    migrationsDir: options.migrationsDir,
    backupDir,
  });

  let checkpointTimer: ReturnType<typeof setInterval> | null = null;
  if (isFileDb && !options.skipCheckpointTimer) {
    checkpointTimer = setInterval(() => {
      try {
        db.exec("PRAGMA wal_checkpoint(PASSIVE)");
      } catch {
        // Ignore transient checkpoint errors while DB is busy.
      }
    }, CHECKPOINT_INTERVAL_MS);
    checkpointTimer.unref();
  }

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    if (checkpointTimer) {
      clearInterval(checkpointTimer);
      checkpointTimer = null;
    }
    try {
      if (isFileDb) {
        db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
      }
    } finally {
      db.close();
    }
  };

  return {
    db,
    dbPath,
    backupDir,
    walMode,
    close,
  };
}

export function getSchemaVersion(db: DatabaseSync): number {
  const row = db
    .prepare(
      "SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations",
    )
    .get() as { version: number };
  return row.version;
}
