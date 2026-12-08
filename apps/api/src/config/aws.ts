import { GetSecretValueCommand, SecretsManagerClient } from "@aws-sdk/client-secrets-manager";
import { z } from "zod";

const secrets = new SecretsManagerClient({ useDualstackEndpoint: process.env.PAYMATES_AWS_DUALSTACK === "true" });

export async function readSecret<T>(arn: string | undefined, schema: z.ZodType<T>) {
  if (!arn) throw new Error("Missing Secrets Manager ARN");
  const { SecretString } = await secrets.send(new GetSecretValueCommand({ SecretId: arn }));
  return schema.parse(JSON.parse(SecretString ?? "null"));
}

export async function databaseUrl(tls: URLSearchParams) {
  const { username, password } = await readSecret(process.env.DATABASE_SECRET_ARN, z.object({
    username: z.string().min(1),
    password: z.string().min(1)
  }));
  const { DATABASE_HOST, DATABASE_PORT, DATABASE_NAME } = process.env;
  if (!DATABASE_HOST || !DATABASE_PORT || !DATABASE_NAME) {
    throw new Error("Incomplete database configuration");
  }
  return `postgresql://${encodeURIComponent(username)}:${encodeURIComponent(password)}@${DATABASE_HOST}:${DATABASE_PORT}/${DATABASE_NAME}?${tls}`;
}
