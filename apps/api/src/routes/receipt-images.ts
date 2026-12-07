import { createHash } from "node:crypto";
import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { SendMessageCommand } from "@aws-sdk/client-sqs";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { Hono } from "hono";
import { z } from "zod";
import type { Prisma } from "../generated/client.js";
import { documentsBucket as bucket, documentsClient as client, documentsSigner as signer, storageTimeout } from "../lib/document-storage.js";
import { jobsQueue, jobsQueueUrl, receiptImageCleanupJob } from "../lib/jobs-queue.js";
import { prisma } from "../lib/prisma.js";
import { activityAccess, getActor, isActivityClosed, notFound, unauthorized } from "./shared.js";

const imageTypes: Record<string, (bytes: Buffer) => boolean> = {
  "image/jpeg": (bytes) => bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255])),
  "image/png": (bytes) => bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
  "image/webp": (bytes) => bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP",
  "image/gif": (bytes) => /^GIF8[79]a$/.test(bytes.toString("ascii", 0, 6)),
};
const objectKey = (id: string) => `receipts/${id}`;

export const receiptImageRoutes = new Hono();

export async function lockReceiptImage(db: Prisma.TransactionClient, id: string) {
  await db.$queryRaw`SELECT id FROM receipt_image WHERE id = ${id}::uuid FOR UPDATE`;
  return db.receiptImage.findUnique({ where: { id } });
}

receiptImageRoutes.post("/activities/:activityId/receipt-images", async (c) => {
  const actor = await getActor(c.req.raw);
  if (!actor) return unauthorized(c);
  const activityId = z.uuid().safeParse(c.req.param("activityId"));
  if (!activityId.success) return notFound(c);
  const activity = await prisma.activity.findFirst({ where: { id: activityId.data, ...activityAccess(actor.id) }, select: { status: true } });
  if (!activity) return notFound(c);
  const formData = await c.req.raw.formData().catch(() => null);
  const id = z.uuid().safeParse(formData?.get("uploadId"));
  const file = formData?.get("image");
  if (!id.success || !(file instanceof File) || !file.size) return c.json({ message: "Thiếu ảnh hóa đơn hoặc mã tải lên." }, 422);
  if (file.size > 4 * 1024 * 1024) return c.json({ message: "Ảnh hóa đơn vượt quá 4 MiB." }, 413);
  const bytes = Buffer.from(await file.arrayBuffer());
  const verify = Object.hasOwn(imageTypes, file.type) ? imageTypes[file.type] : undefined;
  if (!verify?.(bytes)) return c.json({ message: "Hãy chọn ảnh JPEG, PNG, WebP hoặc GIF hợp lệ." }, 415);
  if (!bucket) return c.json({ message: "Kho ảnh hóa đơn chưa được cấu hình." }, 503);
  const checksum = createHash("sha256").update(bytes).digest("hex");
  const previous = await prisma.receiptImage.findUnique({ where: { id: id.data } });
  if (!previous && isActivityClosed(activity.status)) return c.json({ message: "Hoạt động đã kết thúc." }, 409);
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
  await prisma.receiptImage.createMany({
    data: [{ id: id.data, activityId: activityId.data, actorId: actor.id, mime: file.type, checksum, expiresAt }],
    skipDuplicates: true,
  });

  try {
    const result = await prisma.$transaction(async (tx) => {
      const upload = await lockReceiptImage(tx, id.data);
      if (!upload || upload.actorId !== actor.id || upload.activityId !== activityId.data ||
          upload.checksum !== checksum || upload.mime !== file.type) return false;
      if (upload.receiptId) return true;
      if (upload.expiresAt < new Date() || isActivityClosed(activity.status)) return false;
      if (!upload.ready) {
        await client.send(new PutObjectCommand({
          Bucket: bucket, Key: objectKey(id.data), Body: bytes, ContentType: file.type,
          CacheControl: "private, no-store",
        }), storageTimeout());
        await tx.receiptImage.update({ where: { id: id.data }, data: { ready: true } });
      }
      return true;
    }, { timeout: 8000 });
    if (!result) return c.json({ message: "Ảnh không khớp yêu cầu tải lên hoặc đã hết hạn." }, 409);
    if (jobsQueueUrl) {
      await jobsQueue.send(new SendMessageCommand({ QueueUrl: jobsQueueUrl, MessageBody: receiptImageCleanupJob }),
        { abortSignal: AbortSignal.timeout(1500) }).catch((error) => console.warn("receipt_image_cleanup_queue", error));
    }
    return c.json({ uploadId: id.data }, 201);
  } catch {
    return c.json({ message: "Chưa lưu được ảnh. Hãy thử lại." }, 503);
  }
});

receiptImageRoutes.get("/activities/:activityId/receipts/:receiptId/image", async (c) => {
  const activityId = z.uuidv4().safeParse(c.req.param("activityId"));
  const receiptId = z.uuid().safeParse(c.req.param("receiptId"));
  if (!activityId.success || !receiptId.success || !bucket) return notFound(c);
  const actor = await getActor(c.req.raw);
  const image = await prisma.receiptImage.findFirst({
    where: {
      receiptId: receiptId.data, activityId: activityId.data, ready: true,
      OR: [{ shared: true }, ...(actor ? [{ receipt: { activity: activityAccess(actor.id) } }] : [])],
    },
  });
  if (!image) return notFound(c);
  const url = await getSignedUrl(signer, new GetObjectCommand({
    Bucket: bucket, Key: objectKey(image.id), ResponseCacheControl: "private, no-store",
  }), { expiresIn: 60 });
  c.header("Cache-Control", "no-store");
  return c.json({ url });
});

export async function cleanReceiptImages() {
  if (!bucket) return;
  // Bound each sweep so it fits within the worker's two-minute timeout.
  const rows = await prisma.receiptImage.findMany({
    where: { receiptId: null, expiresAt: { lt: new Date() } }, take: 4, orderBy: { expiresAt: "asc" },
  });
  for (const { id } of rows) {
    await prisma.$transaction(async (tx) => {
      const row = await lockReceiptImage(tx, id);
      if (!row || row.receiptId || row.expiresAt >= new Date()) return;
      const key = objectKey(id);
      while (true) {
        const version = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }), storageTimeout())
          .catch((error) => {
            if (error.$metadata?.httpStatusCode === 404) return null;
            throw error;
          });
        if (!version) break;
        await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key, VersionId: version.VersionId }), storageTimeout());
        if (!version.VersionId) break;
      }
      await tx.receiptImage.delete({ where: { id } });
    }, { timeout: 25_000 });
  }
}
