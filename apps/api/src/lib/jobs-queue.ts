import { SQSClient } from "@aws-sdk/client-sqs";
import "../config/env.js";

export const jobsQueueUrl = process.env.PAYMATES_PERSONAL_REMINDER_QUEUE;
const endpoint = process.env.PAYMATES_QUEUE_ENDPOINT;
const useDualstackEndpoint = !endpoint && process.env.PAYMATES_AWS_DUALSTACK === "true";
export const jobsQueue = new SQSClient({
  endpoint,
  region: process.env.AWS_REGION || "ap-southeast-1",
  useDualstackEndpoint,
  // An IPv4 queue URL must not override the IPv6-capable SDK endpoint.
  useQueueUrlAsEndpoint: !useDualstackEndpoint,
});
export const receiptImageCleanupJob = "receipt-image-cleanup";
