import { api, fetchMutation } from "@/app/api/_lib/convex";
import { auth } from "@clerk/nextjs/server";
import { NextRequest, NextResponse } from "next/server";

export async function POST(request: NextRequest) {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json();
  try {
    const result = await fetchMutation(api.contests.reviewJoinRequest, {
      requestId: body.requestId,
      status: body.status,
      organiserId: userId
    });
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "Could not review join request" },
      { status: 400 }
    );
  }
}
