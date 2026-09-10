import { api, fetchMutation, fetchQuery } from "@/app/api/_lib/convex";
import { auth } from "@clerk/nextjs/server";
import { NextRequest, NextResponse } from "next/server";

export async function GET() {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }

  try {
    const users = await fetchQuery(api.users.list, { id: userId });
    const user = users[0];
    if (!user) {
      return NextResponse.json({ message: "User not found" }, { status: 404 });
    }
    return NextResponse.json(user);
  } catch (error) {
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "Could not load profile" },
      { status: 404 }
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
    const user = await fetchMutation(api.users.updateProfile, {
      userId,
      username: body?.username,
      fullName: body?.fullName,
      organisation: body?.organisation,
      dob: body?.dob
    });
    return NextResponse.json(user);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not update profile";
    if (message.includes("USERNAME_TAKEN")) {
      return NextResponse.json({ message: "Username taken" }, { status: 409 });
    }
    if (message.includes("INVALID_USERNAME")) {
      return NextResponse.json({ message: "Invalid username" }, { status: 400 });
    }
    if (message.includes("USER_NOT_FOUND")) {
      return NextResponse.json({ message: "User not found" }, { status: 404 });
    }
    return NextResponse.json({ message }, { status: 400 });
  }
}

