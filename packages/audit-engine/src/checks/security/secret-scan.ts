/**
 * Conservative, bounded secret pattern scanner.
 * Never returns raw secret values — only type labels.
 */

const MAX_SCAN_BYTES = 64_000;
const MAX_MATCHES = 8;

type SecretRule = {
  type: string;
  /** Non-backtracking-ish patterns with length bounds. */
  test: (text: string) => boolean;
};

const RULES: SecretRule[] = [
  {
    type: "bearer_token",
    test: (t) => /\bBearer\s+[A-Za-z0-9\-._~+/]{20,200}={0,2}\b/.test(t),
  },
  {
    type: "private_key_marker",
    test: (t) => /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/.test(t),
  },
  {
    type: "aws_access_key",
    test: (t) => /\bAKIA[0-9A-Z]{16}\b/.test(t),
  },
  {
    type: "api_key_field",
    test: (t) =>
      /["'](?:api[_-]?key|access[_-]?token|secret[_-]?key|client[_-]?secret)["']\s*:\s*["'][^"']{12,200}["']/i.test(
        t,
      ),
  },
  {
    type: "database_url_with_credentials",
    test: (t) => /\b(?:postgres|mysql|mongodb|redis):\/\/[^/\s:]+:[^@\s]{1,120}@[\w.-]+/i.test(t),
  },
  {
    type: "openai_sk_prefix",
    test: (t) => /\bsk-[A-Za-z0-9]{20,80}\b/.test(t),
  },
];

export type SecretScanResult = {
  detected: boolean;
  types: string[];
};

export function scanSecrets(body: Buffer | string): SecretScanResult {
  const buf = typeof body === "string" ? Buffer.from(body) : body;
  const slice = buf.subarray(0, Math.min(buf.length, MAX_SCAN_BYTES)).toString("utf8");
  const types: string[] = [];
  for (const rule of RULES) {
    if (types.length >= MAX_MATCHES) break;
    try {
      if (rule.test(slice)) types.push(rule.type);
    } catch {
      // ignore pathological regex failures
    }
  }
  return { detected: types.length > 0, types };
}
