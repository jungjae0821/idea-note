import { env } from "cloudflare:workers";

export function isAppOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  return !origin || origin === new URL(request.url).origin || origin === env.PUBLIC_APP_ORIGIN;
}
