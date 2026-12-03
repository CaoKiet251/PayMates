import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { vietQrMemo, vietQrPayload } from "@paymates/vietqr";
import { PNG } from "pngjs";
import qrcode from "qrcode-generator";
import { documentsBucket, documentsClient, documentsSigner, storageTimeout } from "./document-storage.js";

type PaymentAccount = { bankName: string | null; bankAccount: string | null; bankHolder: string | null };

export function memberPaymentQr(activityId: string, personId: string, amount: number, account: PaymentAccount) {
  if (!account.bankName || !account.bankAccount || !account.bankHolder?.trim()) return null;
  return vietQrPayload({
    bankName: account.bankName, bankAccount: account.bankAccount, amount, memo: vietQrMemo(activityId, personId),
  });
}

function qrPng(payload: string) {
  const qr = qrcode(0, "M");
  qr.addData(payload);
  qr.make();
  const modules = qr.getModuleCount();
  const scale = 8;
  const margin = 4;
  const size = (modules + 2 * margin) * scale;
  const image = new PNG({ width: size, height: size });
  image.data.fill(255);
  const border = margin * scale;
  for (let row = 0; row < modules; row++) {
    for (let column = 0; column < modules; column++) {
      if (!qr.isDark(row, column)) continue;
      const x = (border + column * scale) * 4;
      const y = border + row * scale;
      for (let offset = 0; offset < scale; offset++) {
        const start = (y + offset) * size * 4 + x;
        image.data.fill(0, start, start + scale * 4);
        for (let alpha = start + 3; alpha < start + scale * 4; alpha += 4) image.data[alpha] = 255;
      }
    }
  }
  return PNG.sync.write(image);
}

export async function storePaymentQr(deliveryId: string, payload: string) {
  if (!documentsBucket) throw new Error("Kho ảnh VietQR chưa được cấu hình.");
  const Key = `payment-qr/${deliveryId}.png`;
  await documentsClient.send(new PutObjectCommand({
    Bucket: documentsBucket, Key, Body: qrPng(payload), ContentType: "image/png", CacheControl: "private, no-store",
  }), storageTimeout());
  return getSignedUrl(documentsSigner, new GetObjectCommand({
    Bucket: documentsBucket, Key,
  }), { expiresIn: 15 * 60 });
}
