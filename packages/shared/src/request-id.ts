import { randomUUID } from "node:crypto";

export const REQUEST_ID_HEADER = "x-request-id";

export function createRequestId(existing?: string | null): string {
  if (existing && existing.trim().length > 0 && existing.length <= 128) {
    return existing.trim();
  }
  return randomUUID();
}
