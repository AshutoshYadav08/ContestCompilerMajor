import { api, fetchMutation, fetchQuery } from "@/app/api/_lib/convex";
import { auth } from "@clerk/nextjs/server";
import { NextRequest, NextResponse } from "next/server";

export async function GET(request: NextRequest) {
  const submissionId = request.nextUrl.searchParams.get("id");
  if (!submissionId) {
    return NextResponse.json({ message: "Submission id is required" }, { status: 400 });
  }
  try {
    const submission = await fetchQuery(api.submissions.getById, { submissionId });
    return submission
      ? NextResponse.json(submission)
      : NextResponse.json({ message: "Submission not found" }, { status: 404 });
  } catch (error) {
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "Could not fetch submission" },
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
    const result = await fetchMutation(api.submissions.queue, { ...body, participantId: userId });
    return NextResponse.json(result, { status: 202 });
  } catch (error) {
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "Submission failed" },
      { status: 400 }
    );
  }
}

