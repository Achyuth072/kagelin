import type { NextRequest } from "next/server";
import { getCloudCalDavDeps } from "@/lib/api/caldav-cloud-deps";
import { handleCalDavProxy } from "@/lib/api/handlers/caldav";

type ProxyContext = {
  params: Promise<{ connectionId: string; path?: string[] }>;
};

async function forward(request: NextRequest, { params }: ProxyContext) {
  const { deps, error } = await getCloudCalDavDeps();
  if (error) return error;
  const { connectionId, path } = await params;
  return handleCalDavProxy(request, connectionId, path ?? [], deps);
}

export const GET = forward;
export const PUT = forward;
export const DELETE = forward;
export const HEAD = forward;
export const OPTIONS = forward;
// App Router only exports standard HTTP methods; PROPFIND/REPORT arrive via POST + X-CalDAV-Method.
export const POST = forward;
