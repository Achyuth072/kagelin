import type { NextRequest } from "next/server";
import { handleWebDavProxy } from "@/lib/api/handlers/webdav";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ path?: string[] }> },
) {
  return handleWebDavProxy(request, (await params).path ?? []);
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ path?: string[] }> },
) {
  return handleWebDavProxy(request, (await params).path ?? []);
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ path?: string[] }> },
) {
  return handleWebDavProxy(request, (await params).path ?? []);
}

export async function OPTIONS(
  request: NextRequest,
  { params }: { params: Promise<{ path?: string[] }> },
) {
  return handleWebDavProxy(request, (await params).path ?? []);
}

// App Router only exports standard HTTP methods; non-standard WebDAV methods arrive via POST.
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ path?: string[] }> },
) {
  return handleWebDavProxy(request, (await params).path ?? []);
}
