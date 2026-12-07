import { SQSClient } from "@aws-sdk/client-sqs";
import "../config/env.js";

export const jobsQueueUrl = process.env.PAYMATES_PERSONAL_REMINDER_QUEUE;
export const jobsQueue = new SQSClient({
  endpoint: process.env.PAYMATES_QUEUE_ENDPOINT,
  region: process.env.AWS_REGION || "ap-southeast-1",
});
export const receiptImageCleanupJob = "receipt-image-cleanup";
