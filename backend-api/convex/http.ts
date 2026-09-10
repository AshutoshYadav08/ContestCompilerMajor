import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { api } from "./_generated/api";
import { Webhook } from "svix";

const http = httpRouter();

function getPrimaryEmail(data: any) {
  const primaryId = data?.primary_email_address_id;
  const addresses = Array.isArray(data?.email_addresses) ? data.email_addresses : [];
  const primary = addresses.find((entry: any) => entry.id === primaryId) || addresses[0];
  return primary?.email_address as string | undefined;
}

http.route({
  path: "/api/clerk/webhook",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const secret = process.env.CLERK_WEBHOOK_SECRET || process.env.CLERK_WEBHOOK_SIGNING_SECRET;
    if (!secret) return new Response(JSON.stringify({ message: "Missing Clerk webhook secret" }), { status: 500, headers: { "Content-Type": "application/json" } });

    const payload = await request.text();
    const headers = {
      "svix-id": request.headers.get("svix-id") || "",
      "svix-timestamp": request.headers.get("svix-timestamp") || "",
      "svix-signature": request.headers.get("svix-signature") || ""
    };

    try {
      const event = new Webhook(secret).verify(payload, headers) as any;
      if (event.type === "user.created" || event.type === "user.updated") {
        const email = getPrimaryEmail(event.data);
        if (!email) return new Response(JSON.stringify({ message: "Email missing in Clerk payload" }), { status: 400, headers: { "Content-Type": "application/json" } });
        const fullName = [event.data?.first_name, event.data?.last_name].filter(Boolean).join(" ") || event.data?.full_name || undefined;
        const user = await ctx.runMutation(api.users.syncFromClerk, {
          clerkUserId: event.data.id,
          email,
          username: event.data?.username ?? undefined,
          fullName,
          imageUrl: event.data?.image_url ?? undefined
        });
        return new Response(JSON.stringify({ ok: true, type: event.type, user }), { status: 200, headers: { "Content-Type": "application/json" } });
      }

      if (event.type === "user.deleted") {
        if (event.data?.id) {
          await ctx.runMutation(api.users.removeById, { clerkUserId: event.data.id });
        }
        return new Response(JSON.stringify({ ok: true, type: event.type }), { status: 200, headers: { "Content-Type": "application/json" } });
      }

      return new Response(JSON.stringify({ ok: true, ignored: true, type: event.type }), { status: 200, headers: { "Content-Type": "application/json" } });
    } catch (error) {
      return new Response(JSON.stringify({ message: error instanceof Error ? error.message : "Invalid Clerk webhook" }), { status: 400, headers: { "Content-Type": "application/json" } });
    }
  })
});

export default http;

