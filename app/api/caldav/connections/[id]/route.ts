import type { NextRequest } from "next/server";
import { getCloudCalDavDeps } from "@/lib/api/caldav-cloud-deps";
import { handleCalDavDisconnect } from "@/lib/api/handlers/caldav";

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { deps, error } = await getCloudCalDavDeps();
  if (error) return error;
  const { id } = await params;
  return handleCalDavDisconnect(id, deps);
}
