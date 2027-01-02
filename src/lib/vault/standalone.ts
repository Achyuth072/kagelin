import {
  serializeFrontmatter,
  type NoteFrontmatter,
} from "@/lib/vault/frontmatter";
import {
  notePath,
  resolveCollisionPath,
  slugifyNoteTitle,
} from "@/lib/vault/paths";
import type { NoteVaultAdapter, VaultFileMeta } from "@/lib/vault/types";
import { randomUuid } from "@/lib/utils/uuid";

export interface CreatedStandaloneNote {
  meta: VaultFileMeta;
  frontmatter: NoteFrontmatter;
  content: string;
}

export async function createStandaloneNote(
  adapter: NoteVaultAdapter,
  existingPaths?: readonly string[],
  title = "Untitled",
  body = "",
): Promise<CreatedStandaloneNote> {
  const paths =
    existingPaths ?? (await adapter.listFiles()).map((file) => file.path);
  const targetPath = resolveCollisionPath(
    notePath(slugifyNoteTitle(title)),
    paths,
  );
  const now = new Date().toISOString();
  const frontmatter: NoteFrontmatter = {
    id: randomUuid(),
    title,
    created_at: now,
    updated_at: now,
  };
  const content = serializeFrontmatter(frontmatter, body);
  const meta = await adapter.writeFile(targetPath, content, {
    ifNoneMatch: true,
  });
  return { meta, frontmatter, content };
}
