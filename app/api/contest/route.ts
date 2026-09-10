import { api, fetchQuery } from "@/app/api/_lib/convex";
import { NextRequest, NextResponse } from "next/server";

export async function GET(request: NextRequest) {
  const contestId = request.nextUrl.searchParams.get("id");
  if (!contestId) {
    return NextResponse.json({ message: "Contest id is required" }, { status: 400 });
  }
  try {
    const detail = await fetchQuery(api.contests.detail, { contestId });
    return NextResponse.json(detail);
  } catch (error) {
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "Contest not found" },
      { status: 404 }
    );
  }
}
