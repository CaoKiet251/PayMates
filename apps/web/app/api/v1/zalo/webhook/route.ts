const webhookPath = "/api/v1/zalo/webhook";

export async function POST(request: Request) {
  const secret = request.headers.get("X-Bot-Api-Secret-Token");
  if (!secret) return Response.json({ ok: false, message: "Invalid webhook secret." }, { status: 401 });

  const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL || process.env.API_INTERNAL_URL || "http://127.0.0.1:3001";
  try {
    const upstream = await fetch(`${apiBase.replace(/\/$/, "")}${webhookPath}`, {
      method: "POST",
      headers: {
        "Content-Type": request.headers.get("Content-Type") || "application/json",
        "X-Bot-Api-Secret-Token": secret,
      },
      body: await request.text(),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
    return new Response(upstream.body, {
      status: upstream.status,
      headers: { "Content-Type": upstream.headers.get("Content-Type") || "application/json" },
    });
  } catch {
    return Response.json({ ok: false, message: "Webhook service unavailable." }, { status: 502 });
  }
}
