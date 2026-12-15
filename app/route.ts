export function GET() {
  return Response.json({ service: "idea-note-api", status: "ok", health: "/common/health" }, { headers: { "Cache-Control": "no-store" } });
}
