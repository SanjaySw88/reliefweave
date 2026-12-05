import { z } from 'zod';

const PHONE_REGEX = /^[+]?[0-9\s().-]{7,20}$/;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const positiveQuantitySchema = z
  .number({ message: 'Quantity must be a whole number.' })
  .int('Quantity must be a whole number.')
  .min(1, 'Quantity must be at least 1.')
  .max(100000, 'Quantity cannot exceed 100,000 units per transaction.');

export const nonNegativeApprovedQuantitySchema = z
  .number({ message: 'Approved quantity must be a whole number.' })
  .int('Approved quantity must be a whole number.')
  .min(0, 'Approved quantity cannot be negative.')
  .max(10000, 'Approved quantity cannot exceed 10,000 units.');

export const reliefRequestItemInputSchema = z.object({
  resourceId: z.string().trim().regex(UUID_REGEX, 'Invalid resource identifier.'),
  requestedQuantity: z
    .number({ message: 'Requested quantity must be a whole number.' })
    .int('Requested quantity must be a whole number.')
    .min(1, 'Requested quantity must be at least 1.')
    .max(10000, 'Requested quantity cannot exceed 10,000 per item.'),
});

export const reliefRequestSubmissionSchema = z
  .object({
    idempotencyKey: z
      .string()
      .trim()
      .min(8, 'A valid idempotency key is required.')
      .max(128, 'Idempotency key is too long.'),
    contactName: z
      .string()
      .trim()
      .min(2, 'Full name must be at least 2 characters.')
      .max(120, 'Full name must be 120 characters or fewer.'),
    contactPhone: z
      .string()
      .trim()
      .min(7, 'Phone number must be at least 7 characters.')
      .max(20, 'Phone number must be 20 characters or fewer.')
      .regex(PHONE_REGEX, 'Please enter a valid contact phone number.'),
    address: z
      .string()
      .trim()
      .min(5, 'Please enter a complete delivery address (at least 5 characters).')
      .max(300, 'Delivery address must be 300 characters or fewer.'),
    priority: z.enum(['standard', 'urgent'], {
      message: 'Priority must be standard or urgent.',
    }),
    familySize: z
      .number({ message: 'Family size must be a whole number.' })
      .int('Family size must be a whole number.')
      .min(1, 'Family size must be at least 1.')
      .max(50, 'Family size cannot exceed 50.'),
    infantsCount: z
      .number({ message: 'Infants count must be a whole number.' })
      .int('Infants count must be a whole number.')
      .min(0, 'Infants count cannot be negative.')
      .max(25, 'Infants count cannot exceed 25.'),
    elderlyCount: z
      .number({ message: 'Elderly count must be a whole number.' })
      .int('Elderly count must be a whole number.')
      .min(0, 'Elderly count cannot be negative.')
      .max(25, 'Elderly count cannot exceed 25.'),
    specialNeeds: z
      .string()
      .trim()
      .max(500, 'Special needs notes must be 500 characters or fewer.')
      .transform((v) => (v.length > 0 ? v : undefined))
      .optional(),
    additionalNotes: z
      .string()
      .trim()
      .max(1000, 'Additional notes must be 1,000 characters or fewer.')
      .transform((v) => (v.length > 0 ? v : undefined))
      .optional(),
    items: z
      .array(reliefRequestItemInputSchema)
      .min(1, 'Select at least one relief item with quantity of 1 or more.'),
  })
  .superRefine((data, ctx) => {
    if (data.infantsCount + data.elderlyCount > data.familySize) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['familySize'],
        message: 'Total infants and elderly members cannot exceed family size.',
      });
    }

    const seen = new Set<string>();
    for (const item of data.items) {
      if (seen.has(item.resourceId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['items'],
          message: 'Each resource can only appear once per relief request.',
        });
        break;
      }
      seen.add(item.resourceId);
    }
  });

export const addStockSchema = z.object({
  providerId: z.string().trim().regex(UUID_REGEX, 'Invalid provider identifier.').optional(),
  resourceId: z.string().trim().regex(UUID_REGEX, 'Please select a valid resource.'),
  quantity: positiveQuantitySchema,
  notes: z
    .string()
    .trim()
    .max(300, 'Notes must be 300 characters or fewer.')
    .transform((v) => (v.length > 0 ? v : undefined))
    .optional(),
});

export const reviewRequestDecisionSchema = z.object({
  action: z.literal('review'),
  requestId: z.string().trim().regex(UUID_REGEX, 'Invalid request identifier.'),
  decision: z.enum(['approved', 'rejected'], {
    message: 'Decision must be approved or rejected.',
  }),
  reason: z
    .string()
    .trim()
    .min(5, 'A clear reason (at least 5 characters) is required.')
    .max(500, 'Reason must be 500 characters or fewer.'),
});

export const adjustItemQuantitySchema = z.object({
  action: z.literal('adjust_item'),
  requestId: z.string().trim().regex(UUID_REGEX, 'Invalid request identifier.'),
  requestItemId: z.string().trim().regex(UUID_REGEX, 'Invalid request item identifier.'),
  approvedQuantity: nonNegativeApprovedQuantitySchema,
  explanation: z
    .string()
    .trim()
    .min(5, 'An explanation (at least 5 characters) is required when adjusting quantities.')
    .max(500, 'Explanation must be 500 characters or fewer.'),
});

export type ValidatedReliefRequestSubmission = z.infer<typeof reliefRequestSubmissionSchema>;
export type ValidatedAddStockInput = z.infer<typeof addStockSchema>;
export type ValidatedReviewDecisionInput = z.infer<typeof reviewRequestDecisionSchema>;
export type ValidatedAdjustItemInput = z.infer<typeof adjustItemQuantitySchema>;
