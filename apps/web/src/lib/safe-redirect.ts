const MAX_LENGTH = 200;

// Works out where to send someone after they log in. Anything typed into the address bar
// is untrusted, so only a plain path on THIS site is accepted. Anything else means "/".
export function safeNextPath(value: string | string[] | undefined): string {
  const text = Array.isArray(value) ? value[0] : value;

  if (typeof text !== "string" || text.length === 0 || text.length > MAX_LENGTH) {
    return "/";
  }
  // Must start with exactly one slash. Never "//", and never a backslash.
  if (!text.startsWith("/") || text.startsWith("//") || text.includes("\\")) {
    return "/";
  }
  // No control characters. Tabs and new lines can be used to hide an address.
  for (const char of text) {
    const code = char.charCodeAt(0);
    if (code < 32 || code === 127) return "/";
  }
  // Never bounce between the login and sign-up pages.
  if (/^\/(login|signup)(\/|\?|#|$)/.test(text)) return "/";

  // Belt and braces: after parsing, the address must still point at this site.
  try {
    const parsed = new URL(text, "http://site.invalid");
    if (parsed.origin !== "http://site.invalid") return "/";
  } catch {
    return "/";
  }

  return text;
}

// Builds a Log in or Sign up address that remembers where the person was going.
export function withNext(path: "/login" | "/signup", next: string): string {
  return next === "/" ? path : `${path}?next=${encodeURIComponent(next)}`;
}