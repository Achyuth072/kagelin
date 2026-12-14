import type { NextRequest } from "next/server";
import { getCloudCalDavDeps } from "@/lib/api/caldav-cloud-deps";
import { handleCalDavConnect } from "@/lib/api/handlers/caldav";

export async function POST(request: NextRequest) {
  const { deps, error } = await getCloudCalDavDeps();
  if (error) return error;
  return handleCalDavConnect(request, deps);
}
