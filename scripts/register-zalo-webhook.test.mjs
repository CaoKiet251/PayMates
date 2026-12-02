import assert from "node:assert/strict";
import { test } from "node:test";
import { registerZaloWebhook } from "./register-zalo-webhook.mjs";

const url = "https://paymates.example.test/api/v1/zalo/webhook";
const config = { ZALO_BOT_TOKEN: "1234:fake-token", ZALO_WEBHOOK_SECRET: "fake-secret" };

test("checks the deployed callback before registering and requires Zalo verification", async (t) => {
  const requests = t.mock.method(globalThis, "fetch", async (destination, options) => {
    if (String(destination) === url) {
      assert.equal(options.headers["X-Bot-Api-Secret-Token"], config.ZALO_WEBHOOK_SECRET);
      assert.equal(options.body, "{}");
      return Response.json({ ok: true });
    }
    assert.equal(destination, `https://bot-api.zaloplatforms.com/bot${config.ZALO_BOT_TOKEN}/setWebhook`);
    assert.deepEqual(JSON.parse(options.body), { url, secret_token: config.ZALO_WEBHOOK_SECRET });
    return Response.json({ ok: true, result: { verification: { ok: true } } });
  });
  assert.equal(await registerZaloWebhook(url, config), true);
  assert.deepEqual(requests.mock.calls.map((call) => String(call.arguments[0])), [url, `https://bot-api.zaloplatforms.com/bot${config.ZALO_BOT_TOKEN}/setWebhook`]);
});

test("skips an unconfigured bot and preserves registration when the callback rejects the secret", async (t) => {
  const requests = t.mock.method(globalThis, "fetch", async () => Response.json({ ok: false }, { status: 401 }));
  assert.equal(await registerZaloWebhook(url, {}), false);
  await assert.rejects(registerZaloWebhook(url, { ZALO_BOT_TOKEN: config.ZALO_BOT_TOKEN }), /ZALO_WEBHOOK_SECRET/);
  assert.equal(requests.mock.callCount(), 0);
  await assert.rejects(registerZaloWebhook(url, config), /readiness check \(HTTP 401\)/);
  assert.equal(requests.mock.callCount(), 1);
});

test("reports failed provider verification without logging credentials", async (t) => {
  t.mock.method(globalThis, "fetch", async (destination) => String(destination) === url
    ? Response.json({ ok: true })
    : Response.json({ ok: true, result: { verification: { ok: false, hint: config.ZALO_WEBHOOK_SECRET } } }));
  await assert.rejects(registerZaloWebhook(url, config), { message: "Zalo did not confirm webhook registration (HTTP 200)." });
});
