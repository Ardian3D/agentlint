import { z } from "zod";

export const errorBodySchema = z.object({
  code: z.string().min(1),
  message: z.string().min(1),
  details: z.unknown().nullable().optional(),
});

export const errorEnvelopeSchema = z.object({
  error: errorBodySchema,
  meta: z.object({
    requestId: z.string().min(1),
  }),
});

export type ErrorBody = z.infer<typeof errorBodySchema>;
export type ErrorEnvelope = z.infer<typeof errorEnvelopeSchema>;

export function createErrorEnvelope(
  code: string,
  message: string,
  requestId: string,
  details: unknown = null,
): ErrorEnvelope {
  return {
    error: {
      code,
      message,
      details,
    },
    meta: {
      requestId,
    },
  };
}
