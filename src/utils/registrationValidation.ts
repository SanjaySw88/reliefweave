import { z } from 'zod';

const PHONE_REGEX = /^[+]?[0-9\s().-]{7,20}$/;
const POSTAL_CODE_REGEX = /^[A-Za-z0-9][A-Za-z0-9\s-]{2,11}$/;

const optionalTrimmedString = (maxLength: number, label: string) =>
  z
    .string()
    .trim()
    .max(maxLength, `${label} must be ${maxLength} characters or fewer.`)
    .transform((value) => (value.length > 0 ? value : undefined))
    .optional();

const optionalPostalCodeSchema = z
  .string()
  .trim()
  .superRefine((value, ctx) => {
    if (!value) {
      return;
    }
    if (!POSTAL_CODE_REGEX.test(value)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Postal code must be 3–12 letters, numbers, spaces, or hyphens.',
      });
    }
  })
  .transform((value) => (value.length > 0 ? value : undefined))
  .optional();

const optionalAddressSchema = z
  .string()
  .trim()
  .max(200, 'Address must be 200 characters or fewer.')
  .superRefine((value, ctx) => {
    if (value.length > 0 && value.length < 3) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Address must be at least 3 characters if provided.',
      });
    }
  })
  .transform((value) => (value.length > 0 ? value : undefined))
  .optional();

const optionalLatitudeSchema = z
  .number({ message: 'Latitude must be a valid number.' })
  .refine((value) => Number.isFinite(value) && value >= -90 && value <= 90, {
    message: 'Latitude must be between -90 and 90.',
  })
  .nullable()
  .transform((value) => (value === null ? undefined : value))
  .optional();

const optionalLongitudeSchema = z
  .number({ message: 'Longitude must be a valid number.' })
  .refine((value) => Number.isFinite(value) && value >= -180 && value <= 180, {
    message: 'Longitude must be between -180 and 180.',
  })
  .nullable()
  .transform((value) => (value === null ? undefined : value))
  .optional();

export const publicRoleSchema = z
  .string()
  .trim()
  .transform((value) => value.toLowerCase())
  .superRefine((value, ctx) => {
    if (value === 'admin') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Administrator accounts cannot be created through public registration.',
      });
      return;
    }
    if (value !== 'provider' && value !== 'beneficiary') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Role must be either provider or beneficiary.',
      });
    }
  })
  .transform((value) => value as 'provider' | 'beneficiary');

const baseProfileFields = {
  role: publicRoleSchema,
  fullName: z
    .string()
    .trim()
    .min(2, 'Full name must be at least 2 characters.')
    .max(120, 'Full name must be 120 characters or fewer.'),
  phone: z
    .string()
    .trim()
    .min(7, 'Phone number must be at least 7 characters.')
    .max(20, 'Phone number must be 20 characters or fewer.')
    .regex(PHONE_REGEX, 'Please enter a valid phone number.'),
  organisationName: optionalTrimmedString(160, 'Organisation name'),
  address: optionalAddressSchema,
  city: optionalTrimmedString(100, 'City'),
  state: optionalTrimmedString(100, 'State / Province'),
  postalCode: optionalPostalCodeSchema,
  latitude: optionalLatitudeSchema,
  longitude: optionalLongitudeSchema,
};

export const registrationSchema = z
  .object({
    ...baseProfileFields,
    email: z
      .string()
      .trim()
      .toLowerCase()
      .email('Please enter a valid email address.')
      .max(254, 'Email address is too long.'),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters long.')
      .max(128, 'Password must be 128 characters or fewer.')
      .refine((val) => /[A-Za-z]/.test(val) && /[0-9]/.test(val), {
        message: 'Password must include at least one letter and one number.',
      }),
  })
  .superRefine((data, ctx) => {
    const hasLat = data.latitude !== undefined;
    const hasLng = data.longitude !== undefined;
    if (hasLat !== hasLng) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: hasLat ? ['longitude'] : ['latitude'],
        message: 'Both latitude and longitude must be provided together.',
      });
    }
  });

export const completeOAuthProfileSchema = z
  .object({
    ...baseProfileFields,
  })
  .superRefine((data, ctx) => {
    const hasLat = data.latitude !== undefined;
    const hasLng = data.longitude !== undefined;
    if (hasLat !== hasLng) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: hasLat ? ['longitude'] : ['latitude'],
        message: 'Both latitude and longitude must be provided together.',
      });
    }
  });

export type ValidatedRegistrationInput = z.infer<typeof registrationSchema>;
export type ValidatedOAuthProfileInput = z.infer<typeof completeOAuthProfileSchema>;

export type FieldErrorMap = Partial<Record<string, string>>;

export function extractFieldErrors(error: z.ZodError): FieldErrorMap {
  const fieldErrors: FieldErrorMap = {};
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? String(issue.path[0]) : '_form';
    if (!fieldErrors[key]) {
      fieldErrors[key] = issue.message;
    }
  }
  return fieldErrors;
}
