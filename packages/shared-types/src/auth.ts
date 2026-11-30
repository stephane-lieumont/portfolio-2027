import { z } from 'zod';

/** The admin's sign-in (ADR-0019): both factors in one request, so no answer tells which failed. */
export const loginInputSchema = z.object({
  email: z.email().max(254),
  password: z.string().min(1).max(200),
  code: z.string().regex(/^\d{6}$/, 'expected a 6-digit code'),
});
export type LoginInput = z.infer<typeof loginInputSchema>;

/** The open session, as the admin reads it: who, and the token every write must echo. */
export const adminSessionSchema = z.object({
  email: z.email(),
  csrfToken: z.string().min(32),
});
export type AdminSession = z.infer<typeof adminSessionSchema>;

export const apiErrorSchema = z.object({
  error: z.string(),
  message: z.string(),
  details: z.unknown().optional(),
});
export type ApiError = z.infer<typeof apiErrorSchema>;
