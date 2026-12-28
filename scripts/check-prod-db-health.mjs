#!/usr/bin/env node
import { execFileSync } from "node:child_process";

const REQUIRED_CRON_JOBS = [
  "process-notification-queue",
  "system-daily-briefing",
  "enqueue-habit-reminders",
];

function parseArgs(argv) {
  const opts = {
    remote: null,
    since: null,
    waitSeconds: 0,
    skipBacklog: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--remote" && argv[i + 1]) {
      opts.remote = argv[++i];
    } else if (arg.startsWith("--remote=")) {
      opts.remote = arg.slice("--remote=".length);
    } else if (arg === "--since" && argv[i + 1]) {
      opts.since = argv[++i];
    } else if (arg === "--wait-seconds" && argv[i + 1]) {
      opts.waitSeconds = Number(argv[++i]);
    } else if (arg === "--skip-backlog") {
      opts.skipBacklog = true;
    } else if (arg === "--help" || arg === "-h") {
      console.log(
        "Usage: node scripts/check-prod-db-health.mjs --remote <project-ref> [--since <ISO-UTC>] [--wait-seconds <n>] [--skip-backlog]",
      );
      process.exit(0);
    }
  }
  if (!opts.remote || !/^[a-z0-9-]+$/.test(opts.remote)) {
    throw new Error("Missing or invalid --remote <project-ref>");
  }
  if (
    opts.since !== null &&
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(opts.since)
  ) {
    throw new Error(
      "Invalid --since timestamp (expected ISO-8601 UTC like 2026-12-28T04:00:00Z)",
    );
  }
  if (!Number.isFinite(opts.waitSeconds) || opts.waitSeconds < 0) {
    throw new Error("Invalid --wait-seconds value");
  }
  return opts;
}

function runSupabaseQuery(remote, sql) {
  // Force --agent=no -o json so output is a deterministic JSON array in both CI and local shells.
  const args = [
    "db",
    "query",
    "--agent",
    "no",
    "-o",
    "json",
    `--remote=${remote}`,
    "--read-only",
    sql,
  ];
  let stdout;
  try {
    stdout = execFileSync("supabase", args, {
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (err) {
    if (err && err.code === "ENOENT") {
      stdout = execFileSync("npx", ["--no-install", "supabase", ...args], {
        encoding: "utf-8",
        stdio: ["ignore", "pipe", "pipe"],
      });
    } else {
      throw err;
    }
  }

  const start = stdout.indexOf("[");
  const end = stdout.lastIndexOf("]");
  if (start === -1 || end === -1 || end < start) {
    throw new Error(`Unexpected supabase db query output:\n${stdout}`);
  }
  const parsed = JSON.parse(stdout.slice(start, end + 1));
  if (!Array.isArray(parsed)) {
    throw new Error(`Missing rows array in query output:\n${stdout}`);
  }
  return parsed;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const failures = [];

  const cronJobs = runSupabaseQuery(
    opts.remote,
    "SELECT jobname, active FROM cron.job;",
  );
  const activeJobs = new Set(
    cronJobs.filter((j) => j.active).map((j) => j.jobname),
  );
  for (const required of REQUIRED_CRON_JOBS) {
    if (!activeJobs.has(required)) {
      failures.push(`Required cron job missing or inactive: ${required}`);
    }
  }

  const httpWhere = opts.since
    ? `created >= '${opts.since}'::timestamptz`
    : "created > now() - interval '15 minutes'";
  const httpSql = `SELECT id, status_code, left(content, 200) AS body, error_msg, created FROM net._http_response WHERE ${httpWhere} ORDER BY id DESC LIMIT 20;`;

  const deadline = Date.now() + opts.waitSeconds * 1000;
  let httpRows = runSupabaseQuery(opts.remote, httpSql);
  while (httpRows.length === 0 && Date.now() < deadline) {
    await sleep(10_000);
    httpRows = runSupabaseQuery(opts.remote, httpSql);
  }

  if (httpRows.length === 0) {
    failures.push(
      opts.since
        ? `No net._http_response rows observed since ${opts.since} (waited ${opts.waitSeconds}s)`
        : "No net._http_response rows in the last 15 minutes (process-queue cron may be stalled)",
    );
  } else {
    const badHttp = httpRows.filter(
      (r) => r.status_code !== 200 || r.error_msg !== null,
    );
    if (badHttp.length > 0) {
      const sample = badHttp
        .slice(0, 3)
        .map(
          (r) =>
            `id=${r.id} status=${r.status_code} err=${r.error_msg ?? "none"} body=${r.body ?? ""}`,
        )
        .join("; ");
      failures.push(
        `${badHttp.length}/${httpRows.length} recent pg_net edge function calls failed: ${sample}`,
      );
    }
  }

  const cronRunWhere = opts.since
    ? `d.start_time >= '${opts.since}'::timestamptz`
    : "d.start_time > now() - interval '1 hour'";
  const failedCronRuns = runSupabaseQuery(
    opts.remote,
    `SELECT j.jobname, d.status, left(d.return_message, 200) AS message, d.start_time FROM cron.job_run_details d JOIN cron.job j ON j.jobid = d.jobid WHERE j.active AND d.status <> 'succeeded' AND ${cronRunWhere} ORDER BY d.start_time DESC LIMIT 10;`,
  );
  if (failedCronRuns.length > 0) {
    const sample = failedCronRuns
      .slice(0, 3)
      .map((r) => `${r.jobname} (${r.status}): ${r.message}`)
      .join("; ");
    failures.push(
      `${failedCronRuns.length} active pg_cron run(s) failed: ${sample}`,
    );
  }

  if (!opts.skipBacklog) {
    const [backlog] = runSupabaseQuery(
      opts.remote,
      "SELECT count(*)::int AS overdue_count, min(scheduled_at) AS oldest_overdue FROM notification_queue WHERE status = 'pending' AND scheduled_at < now() - interval '15 minutes';",
    );
    if (backlog && Number(backlog.overdue_count) > 0) {
      failures.push(
        `${backlog.overdue_count} notification_queue row(s) overdue >15m (oldest: ${backlog.oldest_overdue})`,
      );
    }
  }

  if (failures.length > 0) {
    console.error(`Prod DB health check FAILED for ${opts.remote}:`);
    for (const msg of failures) {
      console.error(`  - ${msg}`);
    }
    process.exit(1);
  }

  console.log(
    `Prod DB health check PASSED for ${opts.remote} (${httpRows.length} HTTP 200 pg_net responses checked, ${REQUIRED_CRON_JOBS.length} cron jobs active, 0 cron failures${opts.skipBacklog ? "" : ", 0 overdue notifications"}).`,
  );
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
