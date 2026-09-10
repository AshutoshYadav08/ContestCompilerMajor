import { api, fetchQuery } from "@/app/api/_lib/convex";
import { NextRequest, NextResponse } from "next/server";

export async function GET(request: NextRequest) {
  const id = request.nextUrl.searchParams.get("id") || undefined;
  try {
    const users = await fetchQuery(api.users.list, { ...(id ? { id } : {}) });
    if (id) {
      return users[0]
        ? NextResponse.json(users[0])
        : NextResponse.json({ message: "User not found" }, { status: 404 });
    }
    return NextResponse.json(users);
  } catch (error) {
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "Could not load users" },
      { status: 500 }
    );
  }
}
