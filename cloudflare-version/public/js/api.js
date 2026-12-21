const K = "rm_token";
export const token = () => { try { return !!localStorage.getItem(K); } catch (e) { return false; } };
export const setToken = t => { try { if(t) localStorage.setItem(K, "1"); else { localStorage.removeItem(K); fetch("/api/auth/logout", {method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:"{}"}).catch(()=>{}); } } catch (e) {} };
const HELP = "The RoomieMatch server did not answer. Run npm start in the project folder, then open http://localhost:3000 (not the HTML file directly, and not Live Server).";
export async function api(path, method = "GET", body) {
  let r;
  try { r = await fetch("/api" + path, { method, credentials:"same-origin", headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(path.startsWith("/ai/") ? 90000 : 30000) }); }
  catch (e) { if (e?.name === "TimeoutError" || e?.name === "AbortError") throw new Error("This request took too long. Please check your connection and try again."); throw new Error("Could not reach RoomieMatch. Check your connection and try again."); }
  if (!(r.headers.get("content-type") || "").includes("json")) throw new Error(HELP + " (HTTP " + r.status + ")");
  const d = await r.json().catch(() => ({}));
  if (!r.ok) { if (r.status === 401 && token()) { setToken(null); location.reload(); } throw new Error(d.error || "Something went wrong (HTTP " + r.status + ")."); }
  return d;
}
