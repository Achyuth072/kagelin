import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import path from "path";

const rootDir = path.resolve(__dirname, "../../../..");
const schemaSql = readFileSync(
  path.join(rootDir, "supabase/schema.sql"),
  "utf-8",
);

const VERSIONED_TABLES = [
  "projects",
  "tasks",
  "habits",
  "calendar_events",
] as const;

describe("record version schema contract", () => {
  it.each(VERSIONED_TABLES)(
    "declares version INTEGER NOT NULL DEFAULT 1 on %s in schema.sql",
    (table) => {
      const tableRegex = new RegExp(
        `CREATE TABLE IF NOT EXISTS (?:public\\.)?${table}\\s*\\([\\s\\S]*?\\n\\);`,
      );
      const match = schemaSql.match(tableRegex);
      expect(match, `table ${table} not found in schema.sql`).not.toBeNull();
      expect(match![0]).toMatch(
        /\bversion\s+INTEGER\s+NOT\s+NULL\s+DEFAULT\s+1\b/i,
      );
    },
  );

  it("defines increment_record_version() with x-kagelin-reseal preservation and grants EXECUTE", () => {
    expect(schemaSql).toMatch(
      /CREATE OR REPLACE FUNCTION (?:public\.)?increment_record_version\(\)[\s\S]*?x-kagelin-reseal[\s\S]*?NEW\.version\s*:=\s*OLD\.version[\s\S]*?NEW\.version\s*:=\s*OLD\.version\s*\+\s*1/i,
    );
    expect(schemaSql).toMatch(
      /GRANT EXECUTE ON FUNCTION (?:public\.)?increment_record_version\(\) TO authenticated/i,
    );
  });

  it.each(VERSIONED_TABLES)(
    "attaches a BEFORE UPDATE trigger calling increment_record_version() on %s",
    (table) => {
      const triggerRegex = new RegExp(
        `CREATE TRIGGER \\w+\\s+BEFORE UPDATE ON (?:public\\.)?${table}\\s+FOR EACH ROW EXECUTE FUNCTION (?:public\\.)?increment_record_version\\(\\);`,
        "i",
      );
      expect(schemaSql).toMatch(triggerRegex);
    },
  );
});
