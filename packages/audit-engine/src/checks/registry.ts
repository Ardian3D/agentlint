import type { DeterministicCheckDefinition } from "./types.js";
import { transportHttpsDowngrade, transportHttpsEnabled } from "./transport/https.js";
import { httpReachable } from "./transport/reachability.js";
import { contentTypeMatch, contentTypePresent, jsonValid } from "./protocol/content-type.js";
import { errorMachineReadable } from "./protocol/error-envelope.js";
import {
  latencyAcceptable,
  shapeConsistent,
  statusConsistent,
  statusSuccess,
} from "./reliability/consistency.js";
import { internalPath, secretPattern, securityHeaders, stackTrace } from "./security/hygiene.js";
import { requestIdPresent } from "./observability/request-id.js";
import { openApiHint } from "./documentation/openapi-hint.js";

const ALL_CHECKS: readonly DeterministicCheckDefinition[] = Object.freeze([
  httpReachable,
  transportHttpsEnabled,
  transportHttpsDowngrade,
  contentTypePresent,
  contentTypeMatch,
  jsonValid,
  statusSuccess,
  statusConsistent,
  shapeConsistent,
  latencyAcceptable,
  errorMachineReadable,
  secretPattern,
  stackTrace,
  internalPath,
  securityHeaders,
  requestIdPresent,
  openApiHint,
]);

function assertUniqueIds(checks: readonly DeterministicCheckDefinition[]): void {
  const seen = new Set<string>();
  for (const c of checks) {
    if (seen.has(c.id)) {
      throw new Error(`Duplicate check id: ${c.id}`);
    }
    seen.add(c.id);
  }
}

assertUniqueIds(ALL_CHECKS);

/** Frozen ordered list of production check definitions. */
export function listDeterministicChecks(): readonly DeterministicCheckDefinition[] {
  return ALL_CHECKS;
}

export function listDeterministicCheckIds(): readonly string[] {
  return Object.freeze(ALL_CHECKS.map((c) => c.id));
}

export function getCheckById(id: string): DeterministicCheckDefinition | undefined {
  return ALL_CHECKS.find((c) => c.id === id);
}
