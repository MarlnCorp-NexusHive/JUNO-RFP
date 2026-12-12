// Public sample workspace: a selected workspace/code is not tenant authentication.
// Keep discovery compatible with existing clients, without loading keys or calling a provider.
export default function copilot(req) {
  const options = { headers: { "cache-control": "no-store" } };
  if (req.method === "GET") return Response.json({ ok: false, mode: "sample" }, options);
  return Response.json({ error: req.method === "POST" ? "demo_ai_disabled" : "method_not_allowed" },
    { ...options, status: req.method === "POST" ? 403 : 405 });
}
export const config = { path: "/api/copilot" };
