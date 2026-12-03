import assert from "node:assert/strict";
import { test } from "node:test";
import { paymatesApi } from "../app/paymates-ui/api.js";

test("uploads Firefox audio using the format of the recorded data", async (t) => {
  Object.defineProperty(globalThis, "window", {
    value: { localStorage: { getItem: () => null } },
    configurable: true
  });
  t.after(() => Reflect.deleteProperty(globalThis, "window"));

  t.mock.method(globalThis, "fetch", async (_path: string, init: RequestInit) => {
    const audio = (init.body as FormData).get("audio");
    assert.ok(audio instanceof File);
    assert.equal(audio.type, "audio/ogg; codecs=opus");
    assert.equal(await audio.text(), "first chunksecond chunk");
    return Response.json({ transcript: "Nội dung ghi âm", language: "vi" });
  });

  const chunks = [
    new Blob(["first chunk"], { type: "audio/ogg; codecs=opus" }),
    new Blob(["second chunk"], { type: "audio/ogg; codecs=opus" }),
  ];
  const result = await paymatesApi.transcribe(chunks, "");
  assert.equal(result.transcript, "Nội dung ghi âm");
});
