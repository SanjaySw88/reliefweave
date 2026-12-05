import { z } from 'zod';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const calculateAllocationSchema = z.object({
  action: z.literal('calculate'),
  resourceId: z
    .string()
    .trim()
    .regex(UUID_REGEX, 'Invalid resource identifier.')
    .optional(),
  notes: z
    .string()
    .trim()
    .max(500, 'Notes must be 500 characters or fewer.')
    .transform((v) => (v.length > 0 ? v : undefined))
    .optional(),
});

export const confirmAllocationSchema = z.object({
  action: z.literal('confirm'),
  allocationId: z.string().trim().regex(UUID_REGEX, 'Invalid allocation identifier.'),
  leadProviderId: z
    .string()
    .trim()
    .regex(UUID_REGEX, 'A valid lead provider must be selected.'),
  notes: z
    .string()
    .trim()
    .max(500, 'Notes must be 500 characters or fewer.')
    .transform((v) => (v.length > 0 ? v : undefined))
    .optional(),
});

export const cancelAllocationSchema = z.object({
  action: z.literal('cancel'),
  allocationId: z.string().trim().regex(UUID_REGEX, 'Invalid allocation identifier.'),
  reason: z
    .string()
    .trim()
    .min(5, 'A cancellation reason (at least 5 characters) is required.')
    .max(500, 'Reason must be 500 characters or fewer.'),
});

export const approveOrderSchema = z.object({
  action: z.literal('approve'),
  orderId: z.string().trim().regex(UUID_REGEX, 'Invalid order identifier.'),
  notes: z
    .string()
    .trim()
    .max(500, 'Approval notes must be 500 characters or fewer.')
    .transform((v) => (v.length > 0 ? v : undefined))
    .optional(),
});

export const cancelOrderSchema = z.object({
  action: z.literal('cancel'),
  orderId: z.string().trim().regex(UUID_REGEX, 'Invalid order identifier.'),
  reason: z
    .string()
    .trim()
    .min(5, 'A cancellation reason (at least 5 characters) is required.')
    .max(500, 'Reason must be 500 characters or fewer.'),
});

export const confirmHandoverSchema = z.object({
  action: z.literal('confirm_handover'),
  transferId: z.string().trim().regex(UUID_REGEX, 'Invalid transfer identifier.'),
  notes: z
    .string()
    .trim()
    .max(300, 'Notes must be 300 characters or fewer.')
    .transform((v) => (v.length > 0 ? v : undefined))
    .optional(),
});

export const confirmReceiptSchema = z.object({
  action: z.literal('confirm_receipt'),
  transferId: z.string().trim().regex(UUID_REGEX, 'Invalid transfer identifier.'),
  notes: z
    .string()
    .trim()
    .max(300, 'Notes must be 300 characters or fewer.')
    .transform((v) => (v.length > 0 ? v : undefined))
    .optional(),
});

export type ValidatedCalculateAllocation = z.infer<typeof calculateAllocationSchema>;
export type ValidatedConfirmAllocation = z.infer<typeof confirmAllocationSchema>;
export type ValidatedCancelAllocation = z.infer<typeof cancelAllocationSchema>;
export type ValidatedApproveOrder = z.infer<typeof approveOrderSchema>;
export type ValidatedCancelOrder = z.infer<typeof cancelOrderSchema>;
export type ValidatedConfirmHandover = z.infer<typeof confirmHandoverSchema>;
export type ValidatedConfirmReceipt = z.infer<typeof confirmReceiptSchema>;
