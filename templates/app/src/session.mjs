export const cookieName = "__Secure-timds-app";
const lifetime = 3600;
const cookie = (token, seconds) => `${cookieName}=${token}; Path=/api; Max-Age=${seconds}; Secure; HttpOnly; SameSite=Strict`;
export const clearSession = cookie("", 0);
const hex = bytes => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");
const hash = async token => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)));

// Call only after your own sign-in verifies this person's identity.
// Never pass a request parameter as verifiedPersonId.
export async function createSession({ DB }, verifiedPersonId) {
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  await DB.prepare("INSERT INTO app_sessions (token_hash, person_id, expires_at) VALUES (?, ?, ?)")
    .bind(await hash(token), verifiedPersonId, Date.now() + lifetime * 1000).run();
  return cookie(token, lifetime);
}

export async function sessionHash(request) {
  const prefix = cookieName + "=";
  const matches = (request.headers.get("Cookie") ?? "").split(";").map(part => part.trim()).filter(part => part.startsWith(prefix));
  const token = matches.length === 1 && matches[0].slice(prefix.length);
  return token && /^[0-9a-f]{64}$/.test(token) ? hash(token) : null;
}
