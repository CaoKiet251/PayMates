import assert from "node:assert/strict";
import { test } from "node:test";

process.env.DATABASE_URL = "postgresql://paymates:paymates@localhost:5432/paymates";
process.env.OPENAI_API_KEY = "test-key";
process.env.INTEGRATION_FUNCTION_NAME = "";

const { transcribeAudio } = await import("../src/ai/openai.js");

test("sends browser audio to OpenAI with a filename matching its media type", async (t) => {
  const cases = [
    ["audio/ogg;codecs=opus", "recording.webm", "ogg"],
    ["audio/mp4", "recording.webm", "m4a"],
    ["audio/webm;codecs=opus", "recording.webm", "webm"],
    ["application/octet-stream", "sample.wav", "wav"]
  ];

  for (const [type, browserName, extension] of cases) {
    await t.test(type, async (t) => {
      const audio = new File(["browser recording"], browserName, { type });
      t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
        assert.equal(url, "https://api.openai.com/v1/audio/transcriptions");
        const file = (init.body as FormData).get("file");
        assert.ok(file instanceof File);
        assert.ok(file.name.endsWith(`.${extension}`), `Unexpected filename: ${file.name}`);
        assert.equal(file.type, type);
        assert.equal(await file.text(), "browser recording");
        return Response.json({ text: "Bản ghi thử" });
      });

      assert.deepEqual(await transcribeAudio(audio), { transcript: "Bản ghi thử", language: "vi" });
    });
  }
});
