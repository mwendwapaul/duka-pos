const BASE = import.meta.env.VITE_API_URL || "";
export const token = { get: () => localStorage.getItem("t"), set: t => localStorage.setItem("t", t), clear: () => localStorage.removeItem("t") };
export async function api(path, body, method) {
  const r = await fetch(BASE + "/api" + path, {
    method: method || (body ? "POST" : "GET"),
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + (token.get() || "") },
    body: body ? JSON.stringify(body) : undefined });
  const d = await r.json().catch(() => ({}));
  if (r.status === 401 && token.get() && !path.startsWith("/auth")) { token.clear(); location.reload(); }
  if (!r.ok) throw new Error(d.error || (r.status >= 500 ? "The server is not responding. Please try again." : "Something went wrong"));
  return d;
}
export const KES = n => "KES " + Math.round(Number(n || 0)).toLocaleString("en-KE");
