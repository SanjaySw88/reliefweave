import { z } from 'zod';

/**
 * Accepts international or local phone numbers with 7 to 15 digits
 * and optional leading +, spaces, parentheses, hyphens, or dots.
 */
export const PHONE_PATTERN = /^[+]?[0-9\s().-]{7,20}$/;

/**
 * Accepts 3 to 12 alphanumeric postal/ZIP codes with optional internal space or hyphen
 * (e.g., "600001", "94107", "94107-1234", "SW1A 1AA", "K1A 0B1").
 */
export const POSTAL_CODE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9\s-]{1,10}[A-Za-z0-9]$/;

export interface ValidationCheckResult {
  valid: boolean;
  normalized: string;
  error: string | null;
}

export function validatePhone(raw: string): ValidationCheckResult {
  const normalized = raw.trim();
  if (!normalized) {
    return { valid: false, normalized, error: 'Phone number is required.' };
  }
  if (!PHONE_PATTERN.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'Enter a valid phone number (7–20 characters using digits, +, spaces, hyphens, or parentheses).',
    };
  }
  const digitCount = normalized.replace(/\D/g, '').length;
  if (digitCount < 7 || digitCount > 15) {
    return {
      valid: false,
      normalized,
      error: 'Phone number must contain between 7 and 15 digits.',
    };
  }
  return { valid: true, normalized, error: null };
}

export function validatePostalCode(raw: string): ValidationCheckResult {
  const normalized = raw.trim();
  if (!normalized) {
    return { valid: false, normalized, error: 'Postal code is required.' };
  }
  if (!POSTAL_CODE_PATTERN.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'Postal code must be 3–12 letters or numbers (spaces or hyphens allowed inside).',
    };
  }
  return { valid: true, normalized, error: null };
}

export const beneficiaryProfileUpdateSchema = z.object({
  fullName: z
    .string({ message: 'Full name is required.' })
    .trim()
    .min(2, 'Full name must be at least 2 characters.')
    .max(120, 'Full name must be 120 characters or fewer.'),
  phone: z
    .string({ message: 'Phone number is required.' })
    .trim()
    .superRefine((value, ctx) => {
      const check = validatePhone(value);
      if (!check.valid && check.error) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: check.error,
        });
      }
    }),
  address: z
    .string({ message: 'Address is required.' })
    .trim()
    .min(3, 'Address must be at least 3 characters.')
    .max(200, 'Address must be 200 characters or fewer.'),
  city: z
    .string({ message: 'City is required.' })
    .trim()
    .min(2, 'City must be at least 2 characters.')
    .max(100, 'City must be 100 characters or fewer.'),
  state: z
    .string({ message: 'State / Province is required.' })
    .trim()
    .min(2, 'State / Province must be at least 2 characters.')
    .max(100, 'State / Province must be 100 characters or fewer.'),
  postalCode: z
    .string({ message: 'Postal code is required.' })
    .trim()
    .superRefine((value, ctx) => {
      const check = validatePostalCode(value);
      if (!check.valid && check.error) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: check.error,
        });
      }
    }),
});

export type ValidatedBeneficiaryProfileUpdate = z.infer<typeof beneficiaryProfileUpdateSchema>;

export const PROVIDER_VERIFICATION_STATUSES = ['pending', 'verified', 'rejected'] as const;
export const PROVIDER_AVAILABILITY_STATUSES = ['available', 'limited', 'unavailable'] as const;

export const providerStatusUpdateSchema = z
  .object({
    providerId: z.string().uuid('A valid provider ID is required.'),
    verificationStatus: z.enum(PROVIDER_VERIFICATION_STATUSES).optional(),
    availabilityStatus: z.enum(PROVIDER_AVAILABILITY_STATUSES).optional(),
  })
  .refine(
    (data) => data.verificationStatus !== undefined || data.availabilityStatus !== undefined,
    {
      message: 'Provide at least one status change (verificationStatus or availabilityStatus).',
    }
  );

export type ValidatedProviderStatusUpdate = z.infer<typeof providerStatusUpdateSchema>;

export const BENEFICIARY_VERIFICATION_STATUSES = ['pending', 'verified', 'rejected'] as const;

export const beneficiaryVerificationUpdateSchema = z.object({
  beneficiaryId: z.string().uuid('A valid beneficiary ID is required.'),
  verificationStatus: z.enum(BENEFICIARY_VERIFICATION_STATUSES, {
    message: 'Verification status must be pending, verified, or rejected.',
  }),
});

export type ValidatedBeneficiaryVerificationUpdate = z.infer<
  typeof beneficiaryVerificationUpdateSchema
>;

export function extractDirectoryFieldErrors(error: z.ZodError): Record<string, string> {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? String(issue.path[0]) : '_form';
    if (!fieldErrors[key]) {
      fieldErrors[key] = issue.message;
    }
  }
  return fieldErrors;
}
