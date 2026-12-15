import type { NextRequest } from "next/server";
import { getCloudCalDavDeps } from "@/lib/api/caldav-cloud-deps";
import { handleCalDavUpdateCredentials } from "@/lib/api/handlers/caldav";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { deps, error } = await getCloudCalDavDeps();
  if (error) return error;
  const { id } = await params;
  return handleCalDavUpdateCredentials(request, id, deps);
}
