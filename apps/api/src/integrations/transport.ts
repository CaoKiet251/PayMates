import { InvokeCommand, LambdaClient } from "@aws-sdk/client-lambda";

interface ProviderRequest {
  url: string;
  contentType: string | null;
  authorization: string | null;
  safetyIdentifier?: string | null;
  body: string;
  binary: boolean;
}

interface ProviderResponse {
  status: number;
  body: string;
}

const lambda = new LambdaClient({ maxAttempts: 1, useDualstackEndpoint: process.env.PAYMATES_AWS_DUALSTACK === "true" });

function integrationUrl(destination: string) {
  const url = URL.parse(destination);
  if (!url || url.username || url.password || url.search || url.hash) {
    throw new Error("Invalid integration destination");
  }
  const openai = url.origin === "https://api.openai.com" &&
    ["/v1/responses", "/v1/audio/transcriptions", "/v1/realtime/client_secrets"].includes(url.pathname);
  const zalo = url.origin === "https://bot-api.zaloplatforms.com" && /^\/bot[^/]+\/(?:sendMessage|sendPhoto)$/.test(url.pathname);
  if (!openai && !zalo) throw new Error("Unsupported integration destination");
  return { url, openai };
}

export async function integrationFetch(url: string, init: RequestInit): Promise<Response> {
  const functionName = process.env.INTEGRATION_FUNCTION_NAME;
  if (!functionName) {
    integrationUrl(url);
    const deadline = AbortSignal.timeout(20_000);
    return fetch(url, { ...init, redirect: "error", signal: init.signal ? AbortSignal.any([init.signal, deadline]) : deadline });
  }

  const request = new Request(url, init);
  const binary = typeof init.body !== "string";
  const payload: ProviderRequest = {
    url,
    contentType: request.headers.get("content-type"),
    authorization: request.headers.get("authorization"),
    safetyIdentifier: request.headers.get("openai-safety-identifier"),
    body: binary ? Buffer.from(await request.arrayBuffer()).toString("base64") : await request.text(),
    binary
  };
  const result = await lambda.send(new InvokeCommand({
    FunctionName: functionName,
    Payload: Buffer.from(JSON.stringify(payload))
  }), { abortSignal: request.signal });
  if (result.FunctionError || !result.Payload?.length) throw new Error("Integration Lambda failed");
  const response: ProviderResponse = JSON.parse(Buffer.from(result.Payload).toString("utf8"));
  return new Response(response.body || null, { status: response.status });
}

export async function handler(request: ProviderRequest): Promise<ProviderResponse> {
  const { url, openai } = integrationUrl(request.url);

  try {
    const headers = new Headers();
    if (request.contentType) headers.set("content-type", request.contentType);
    if (request.authorization) headers.set("authorization", request.authorization);
    if (openai && request.safetyIdentifier) headers.set("OpenAI-Safety-Identifier", request.safetyIdentifier);
    const response = await fetch(url, {
      method: "POST",
      headers,
      body: request.binary ? Buffer.from(request.body, "base64") : request.body,
      redirect: "error",
      signal: AbortSignal.timeout(20_000)
    });
    return { status: response.status, body: await response.text() };
  } catch {
    throw new Error("Integration provider request failed");
  }
}
