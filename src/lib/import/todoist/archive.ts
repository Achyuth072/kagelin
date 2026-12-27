import { unzipSync, strFromU8 } from "fflate";

export interface TodoistCsvFile {
  fileName: string;
  projectName: string;
  isInbox: boolean;
  csvContent: string;
}

function basename(path: string): string {
  return path.split("/").pop() ?? path;
}

function stripCsvExtension(fileName: string): string {
  return fileName.replace(/\.csv$/i, "").trim();
}

function isImportableCsv(entryName: string): boolean {
  if (entryName.includes("__MACOSX/")) return false;
  const base = basename(entryName);
  if (!/\.csv$/i.test(base) || base.startsWith(".")) return false;
  return stripCsvExtension(base).length > 0;
}

const MAX_ZIP_ENTRIES = 500;
const MAX_UNCOMPRESSED_BYTES = 50 * 1024 * 1024;

export function extractTodoistCsvFiles(bytes: Uint8Array): TodoistCsvFile[] {
  if (bytes.length === 0) {
    throw new Error("Invalid Todoist backup: file is empty");
  }

  let entries: Record<string, Uint8Array>;
  let entryCount = 0;
  let totalBytes = 0;
  try {
    entries = unzipSync(bytes, {
      filter(file) {
        entryCount++;
        if (entryCount > MAX_ZIP_ENTRIES) {
          throw new Error("Invalid Todoist backup: archive exceeds size limit");
        }
        if (!isImportableCsv(file.name)) return false;
        totalBytes += Math.max(file.originalSize, file.size);
        if (totalBytes > MAX_UNCOMPRESSED_BYTES) {
          throw new Error("Invalid Todoist backup: archive exceeds size limit");
        }
        return true;
      },
    });
  } catch (err) {
    if (
      err instanceof Error &&
      err.message.includes("archive exceeds size limit")
    ) {
      throw err;
    }
    throw new Error("Invalid Todoist backup: not a valid ZIP archive");
  }

  let inflatedBytes = 0;
  for (const data of Object.values(entries)) {
    inflatedBytes += data.byteLength;
    if (inflatedBytes > MAX_UNCOMPRESSED_BYTES) {
      throw new Error("Invalid Todoist backup: archive exceeds size limit");
    }
  }

  const csvEntries = Object.entries(entries)
    .filter(([name, data]) => isImportableCsv(name) && data.length > 0)
    .sort(([a], [b]) => a.localeCompare(b));

  if (csvEntries.length === 0) {
    throw new Error("Invalid Todoist backup: no CSV files found");
  }

  return csvEntries.map(([name, data]) => {
    const fileName = basename(name);
    const rawName = stripCsvExtension(fileName);
    const isInbox = rawName.toLowerCase() === "inbox";
    return {
      fileName,
      projectName: isInbox ? "Inbox" : rawName,
      isInbox,
      csvContent: strFromU8(data),
    };
  });
}
