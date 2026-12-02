import assert from "node:assert/strict";
import { test } from "node:test";
import { POST } from "../app/api/v1/zalo/webhook/route.js";
import { activityShareUrl } from "../app/paymates-ui/share-link.js";

const officialWeb = "https://aws.d24a2nbw4b0i5g.amplifyapp.com";
const webhookUrl = `${officialWeb}/api/v1/zalo/webhook`;

test("uses the configured public website for settlement links", (t) => {
  const original = process.env.NEXT_PUBLIC_WEB_BASE_URL;
  process.env.NEXT_PUBLIC_WEB_BASE_URL = officialWeb;
  t.after(() => {
    if (original === undefined) delete process.env.NEXT_PUBLIC_WEB_BASE_URL;
    else process.env.NEXT_PUBLIC_WEB_BASE_URL = original;
  });

  assert.equal(activityShareUrl("/p/activity", "http://localhost:3000", "member"), `${officialWeb}/p/activity?payer=member`);
  delete process.env.NEXT_PUBLIC_WEB_BASE_URL;
  assert.equal(activityShareUrl("/p/activity", "http://localhost:3000"), "http://localhost:3000/p/activity");
});

test("forwards the Zalo callback and secret to the configured API stage", async (t) => {
  const original = process.env.NEXT_PUBLIC_API_BASE_URL;
  process.env.NEXT_PUBLIC_API_BASE_URL = "https://gateway.example.test/preview/";
  t.after(() => {
    if (original === undefined) delete process.env.NEXT_PUBLIC_API_BASE_URL;
    else process.env.NEXT_PUBLIC_API_BASE_URL = original;
  });

  const body = JSON.stringify({ event_name: "message.text.received" });
  const forward = t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, "https://gateway.example.test/preview/api/v1/zalo/webhook");
    assert.equal(init.method, "POST");
    assert.equal(init.body, body);
    const headers = new Headers(init.headers);
    assert.equal(headers.get("X-Bot-Api-Secret-Token"), "zalo-test-secret");
    assert.equal(headers.get("Cookie"), null);
    return Response.json({ ok: true });
  });

  assert.equal((await POST(new Request(webhookUrl, { method: "POST", body }))).status, 401);
  const response = await POST(new Request(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Bot-Api-Secret-Token": "zalo-test-secret", Cookie: "other=1" },
    body,
  }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
  assert.equal(forward.mock.callCount(), 1);
});
