import { fetchMutation, fetchQuery } from "convex/nextjs";
import { api } from "@convex-api";

const CONVEX_URL = process.env.NEXT_PUBLIC_CONVEX_URL;

if (!CONVEX_URL) {
  throw new Error("Missing NEXT_PUBLIC_CONVEX_URL environment variable");
}

export { api, fetchMutation, fetchQuery };
