import { api, fetchMutation, fetchQuery } from "@/app/api/_lib/convex";
import { NextRequest, NextResponse } from "next/server";

export async function GET(request: NextRequest) {
  const runId = request.nextUrl.searchParams.get("id");
  if (!runId) {
    return NextResponse.json({ message: "Run id is required" }, { status: 400 });
  }
  try {
    const run = await fetchQuery(api.runs.getById, { runId });
    return run
      ? NextResponse.json(run)
      : NextResponse.json({ message: "Run not found" }, { status: 404 });
  } catch (error) {
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "Could not fetch run" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  try {
    const result = await fetchMutation(api.runs.queue, {
      sourceCode: body?.sourceCode ?? "",
      languageId: body?.languageId ?? 71,
      stdin: body?.stdin,
      expectedOutput: body?.expectedOutput,
      contestId: body?.contestId,
      problemId: body?.problemId,
      inputMode: body?.inputMode,
      sampleCaseId: body?.sampleCaseId,
      inputLabel: body?.inputLabel
    });
    return NextResponse.json(result, { status: 202 });
  } catch (error) {
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "Run failed" },
      { status: 400 }
    );
  }
}
