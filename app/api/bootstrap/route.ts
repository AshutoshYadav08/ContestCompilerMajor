import { api, fetchMutation } from "@/app/api/_lib/convex";
import { NextResponse } from "next/server";

export async function POST() {
  try {
    const result = await fetchMutation(api.seed.bootstrap, {});
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "Bootstrap failed" },
      { status: 500 }
    );
  }
}
