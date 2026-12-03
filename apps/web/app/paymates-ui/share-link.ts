export function activityShareUrl(sharePath: string, browserOrigin: string, payerId?: string) {
  const webBase = process.env.NEXT_PUBLIC_WEB_BASE_URL || browserOrigin;
  const url = new URL(sharePath, webBase);
  if (payerId) url.searchParams.set("payer", payerId);
  return url.href;
}
