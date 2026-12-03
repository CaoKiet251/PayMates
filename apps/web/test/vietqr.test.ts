import assert from "node:assert/strict";
import { test } from "node:test";
import { vietQrImage, vietQrPayload } from "../app/paymates-ui/vietqr.js";

test("encodes the NAPAS account and amount with the VietQR example checksum", () => {
  const payload = vietQrPayload({ bankName: "ICB", bankAccount: "113366668888", amount: 79000, memo: "Ung Ho Quy Vac Xin" });
  assert.equal(payload, "00020101021238560010A0000007270126000697041501121133666688880208QRIBFTTA53037045405790005802VN62220818Ung Ho Quy Vac Xin63043ACF");
  assert.ok(payload);
  assert.match(decodeURIComponent(vietQrImage(payload)), /^data:image\/svg\+xml;charset=utf-8,<svg[\s\S]*<path/);
});

test("keeps account leading zeros and rejects invalid or zero-value instructions", () => {
  const input = { bankName: " Techcombank ", bankAccount: "0012 3456", amount: 32001, memo: "PM ACT PAYER" };
  assert.match(vietQrPayload(input) ?? "", /0006970407010800123456.*540532001/);
  assert.equal(vietQrPayload({ ...input, bankName: "Unknown" }), null);
  assert.equal(vietQrPayload({ ...input, bankAccount: "0012/3456" }), null);
  assert.equal(vietQrPayload({ ...input, amount: 0 }), null);
  assert.equal(vietQrPayload({ ...input, amount: 12.5 }), null);
});
