import { z } from "zod";
import { Prisma } from "../generated/client.js";
import { prisma } from "./prisma.js";
import { hashToken } from "../routes/shared.js";

export class AiMutationError extends Error {
  constructor(public readonly status: 409 | 422, message: string) {
    super(message);
  }
}

export async function runAiMutation<T extends Prisma.InputJsonObject>(
  actorId: string,
  operation: string,
  input: Record<string, unknown>,
  write: (tx: Prisma.TransactionClient) => Promise<T>
): Promise<T> {
  if (input.clientRequestId === undefined) return prisma.$transaction(write);
  const requestId = z.uuid().safeParse(input.clientRequestId);
  if (!requestId.success) throw new AiMutationError(422, "Mã xác nhận không hợp lệ.");

  const key = { actorId, operation, requestId: requestId.data };
  const payloadHash = hashToken(JSON.stringify(input, (_key, value: unknown) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return value;
    const entries = Object.entries(value).sort(([left], [right]) => left.localeCompare(right));
    return Object.fromEntries(entries);
  }));

  try {
    return await prisma.$transaction(async (tx) => {
      await tx.aiMutation.create({ data: { ...key, payloadHash } });
      const result = await write(tx);
      await tx.aiMutation.update({ where: { actorId_operation_requestId: key }, data: { result } });
      return result;
    });
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") throw error;
    const previous = await prisma.aiMutation.findUnique({ where: { actorId_operation_requestId: key } });
    if (!previous?.result) throw error;
    if (previous.payloadHash !== payloadHash) {
      throw new AiMutationError(409, "Nội dung xác nhận đã thay đổi. Hãy kiểm tra và xác nhận lại.");
    }
    return previous.result as unknown as T;
  }
}
