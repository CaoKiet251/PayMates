import { S3Client } from "@aws-sdk/client-s3";
import "../config/env.js";

export const documentsBucket = process.env.RECEIPT_IMAGE_BUCKET;
const endpoint = process.env.RECEIPT_IMAGE_ENDPOINT || undefined;
const region = process.env.AWS_REGION || "ap-southeast-1";
export const documentsClient = new S3Client({ endpoint, forcePathStyle: Boolean(endpoint), region });
const browserEndpoint = process.env.RECEIPT_IMAGE_BROWSER_ENDPOINT || undefined;
export const documentsSigner = browserEndpoint
  ? new S3Client({ endpoint: browserEndpoint, forcePathStyle: true, region })
  : documentsClient;
export const storageTimeout = () => ({ abortSignal: AbortSignal.timeout(5000) });
