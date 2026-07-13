/**
 * Client-side URL validation for UX only.
 * Server remains the security authority (DNS, private networks, query policy, etc.).
 */

export type ClientUrlValidation =
  { ok: true; normalized: string } | { ok: false; code: string; message: string };

const MAX_URL_LENGTH = 2048;

export function validateTargetUrlClient(input: string): ClientUrlValidation {
  const trimmed = input.trim();
  if (!trimmed) {
    return { ok: false, code: "REQUIRED", message: "Enter a public HTTP or HTTPS URL." };
  }
  if (trimmed.length > MAX_URL_LENGTH) {
    return {
      ok: false,
      code: "TOO_LONG",
      message: "URL is too long. Use a shorter public endpoint URL.",
    };
  }

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return {
      ok: false,
      code: "MALFORMED",
      message: "Enter a valid URL, for example https://api.example.com/agent.",
    };
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return {
      ok: false,
      code: "SCHEME",
      message: "Only HTTP and HTTPS URLs are supported.",
    };
  }

  if (url.username || url.password) {
    return {
      ok: false,
      code: "CREDENTIALS",
      message: "Remove embedded credentials from the URL before submitting.",
    };
  }

  // Phase 6 MVP: public audit URLs must not include query parameters or fragments.
  if (url.search || trimmed.includes("?")) {
    return {
      ok: false,
      code: "QUERY_NOT_ALLOWED",
      message:
        "Remove query parameters from the URL (everything after ?). Public audits only accept path-only URLs.",
    };
  }

  if (url.hash || trimmed.includes("#")) {
    return {
      ok: false,
      code: "FRAGMENT_NOT_ALLOWED",
      message: "Remove the fragment (everything after #) from the URL before submitting.",
    };
  }

  if (!url.hostname) {
    return { ok: false, code: "HOST", message: "URL must include a hostname." };
  }

  return { ok: true, normalized: trimmed };
}
