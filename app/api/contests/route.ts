import { api, fetchMutation, fetchQuery } from "@/app/api/_lib/convex";
import { auth } from "@clerk/nextjs/server";
import { NextRequest, NextResponse } from "next/server";

export async function GET() {
  try {
    const contests = await fetchQuery(api.contests.list, {});
    return NextResponse.json(contests);
  } catch (error) {
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "Could not load contests" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const { userId } = await auth();

  if (!userId) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json();

  try {
    const result = await fetchMutation(api.contests.create, { ...body, organiserId: userId });
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "Could not create contest" },
      { status: 400 }
    );
  }
}