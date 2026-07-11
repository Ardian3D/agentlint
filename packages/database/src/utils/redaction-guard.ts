import {
  findingEvidenceSchema,
  type FindingEvidence,
  type FindingEvidenceItem,
} from "@agentlint/shared";

const SENSITIVE_PATTERNS: RegExp[] = [
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/i,
  /\b(?:sk|pk|api)[_-]?[a-z0-9]{16,}\b/i,
  /\bBearer\s+[A-Za-z0-9\-._~+/]+=*\b/i,
  /\b(?:password|passwd|secret|token)\s*[:=]\s*\S+/i,
  /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/,
];

const CREDENTIAL_IN_URL = /:\/\/[^/\s]*:[^/\s]*@/i;

/**
 * Validate evidence array and ensure every item has an explicit `redacted` flag.
 * Rejects values that still look like raw secrets when redacted=false is inconsistent.
 */
export function assertEvidenceSafe(evidence: unknown): FindingEvidence {
  const parsed = findingEvidenceSchema.parse(evidence);

  for (const item of parsed) {
    if (!item.redacted && looksSensitive(item.value)) {
      throw new Error(
        `Evidence item "${item.label}" appears sensitive but redacted=false; refuse persistence`,
      );
    }
  }

  return parsed;
}

export function looksSensitive(value: string): boolean {
  if (CREDENTIAL_IN_URL.test(value)) return true;
  return SENSITIVE_PATTERNS.some((re) => re.test(value));
}

export function forceRedactEvidence(items: FindingEvidenceItem[]): FindingEvidence {
  return items.map((item) => {
    if (looksSensitive(item.value) && !item.redacted) {
      return {
        ...item,
        value: "[redacted]",
        redacted: true,
      };
    }
    return item;
  });
}

/** Reject URLs that embed username/password. */
export function assertNoCredentialsInUrl(url: string): void {
  if (CREDENTIAL_IN_URL.test(url)) {
    throw new Error("URL must not contain embedded credentials");
  }
  try {
    const parsed = new URL(url);
    if (parsed.username || parsed.password) {
      throw new Error("URL must not contain embedded credentials");
    }
  } catch (error) {
    if (error instanceof Error && error.message.includes("credentials")) {
      throw error;
    }
    // Invalid URL is handled by callers/normalizers in later phases.
  }
}
