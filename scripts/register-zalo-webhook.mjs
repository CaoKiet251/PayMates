import { text } from "node:stream/consumers";

export async function registerZaloWebhook(webhookUrl, config) {
  const { ZALO_BOT_TOKEN: token, ZALO_WEBHOOK_SECRET: secret } = config;
  if ((token == null || token === "") && (secret == null || secret === "")) return false;
  if (typeof token !== "string" || !/^\d+:[\w-]+$/.test(token)
      || typeof secret !== "string" || secret.length < 8 || secret.length > 256 || secret.trim() !== secret || !/^[\x20-\x7e]+$/.test(secret)) {
    throw new Error("Set a valid ZALO_BOT_TOKEN and ZALO_WEBHOOK_SECRET in the AWS integrations secret.");
  }

  const url = URL.parse(webhookUrl);
  if (!url || url.protocol !== "https:" || url.pathname !== "/api/v1/zalo/webhook"
      || url.username || url.password || url.search || url.hash) {
    throw new Error("The deployment output ZaloWebhookUrl must be the HTTPS PayMates callback URL.");
  }

  const ready = await fetch(url, {
    method: "POST",
    redirect: "error",
    headers: { "Content-Type": "application/json", "X-Bot-Api-Secret-Token": secret },
    body: "{}",
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  const readiness = await ready?.json().catch(() => null);
  if (!ready?.ok || readiness?.ok !== true) {
    throw new Error(`The deployed webhook rejected the readiness check (HTTP ${ready?.status ?? "unavailable"}). Check the callback URL and the API webhook secret.`);
  }

  const response = await fetch(`https://bot-api.zaloplatforms.com/bot${token}/setWebhook`, {
    method: "POST",
    redirect: "error",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url: url.href, secret_token: secret }),
    signal: AbortSignal.timeout(20_000),
  }).catch(() => null);
  const registration = await response?.json().catch(() => null);
  if (!response?.ok || registration?.ok !== true || registration.result?.verification?.ok !== true) {
    const providerCode = Number.isInteger(registration?.error_code) ? `, Zalo code ${registration.error_code}` : "";
    throw new Error(`Zalo did not confirm webhook registration (HTTP ${response?.status ?? "unavailable"}${providerCode}).`);
  }
  return true;
}

if (import.meta.main) {
  let config;
  try {
    config = JSON.parse(await text(process.stdin));
    if (!config || typeof config !== "object" || Array.isArray(config)) throw new Error();
  } catch {
    console.error("Could not read a JSON integrations secret from AWS Secrets Manager.");
    process.exit(1);
  }

  try {
    const registered = await registerZaloWebhook(process.argv[2], config);
    console.log(registered ? "Zalo confirmed webhook registration." : "Zalo credentials are unset. Skipping webhook registration.");
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
