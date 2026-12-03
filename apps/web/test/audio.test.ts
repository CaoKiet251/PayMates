import assert from "node:assert/strict";
import { test } from "node:test";
import { paymatesApi } from "../app/paymates-ui/api.js";
import { formatVndForSpeech } from "../app/paymates-ui/agent/speechMoney.js";

test("reads exact Vietnamese đồng amounts without changing other numbers", () => {
  const cases = [
    ["Tổng 200.000 ₫ cho 4 người.", "Tổng hai trăm ngàn đồng cho 4 người."],
    ["Mỗi người 54.250 VNĐ.", "Mỗi người năm mươi bốn ngàn hai trăm năm mươi đồng."],
    ["Còn 1,2 triệu đồng và 2,5 ngàn VND.", "Còn một triệu hai trăm ngàn đồng và hai ngàn năm trăm đồng."],
    ["Đã trả 1.005.021đ, còn −15 ₫.", "Đã trả một triệu không trăm lẻ năm ngàn không trăm hai mươi mốt đồng, còn âm mười lăm đồng."],
    ["Phí 0 VND, giá 1,250 VND.", "Phí không đồng, giá một ngàn hai trăm năm mươi đồng."],
    ["Có 2 đồng nghiệp, ngày 3/12/2026 và 10 USD.", "Có 2 đồng nghiệp, ngày 3/12/2026 và 10 USD."],
  ];

  for (const [text, expected] of cases) assert.equal(formatVndForSpeech(text), expected);
});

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
