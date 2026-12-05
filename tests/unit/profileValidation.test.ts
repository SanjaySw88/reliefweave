import { describe, expect, it } from 'vitest';
import {
  beneficiaryProfileUpdateSchema,
  beneficiaryVerificationUpdateSchema,
  providerStatusUpdateSchema,
  validatePhone,
  validatePostalCode,
} from '../../src/utils/profileValidation';

describe('Beneficiary profile validation — phone numbers', () => {
  it('accepts valid local and international phone numbers', () => {
    expect(validatePhone('+91 98765 43210').valid).toBe(true);
    expect(validatePhone('+1 (415) 555-0199').valid).toBe(true);
    expect(validatePhone('9876543210').valid).toBe(true);
    expect(validatePhone('044-2345-6789').valid).toBe(true);
    expect(validatePhone('  +44 20 7946 0958  ').normalized).toBe('+44 20 7946 0958');
  });

  it('rejects empty, malformed, too-short, and too-long phone numbers', () => {
    expect(validatePhone('').valid).toBe(false);
    expect(validatePhone('   ').valid).toBe(false);
    expect(validatePhone('12345').valid).toBe(false);
    expect(validatePhone('+++---((()))').valid).toBe(false);
    expect(validatePhone('98765abcde').valid).toBe(false);
    expect(validatePhone('+12345678901234567').valid).toBe(false);
  });
});

describe('Beneficiary profile validation — postal codes', () => {
  it('accepts valid numeric, hyphenated, and alphanumeric postal codes', () => {
    expect(validatePostalCode('600001').valid).toBe(true);
    expect(validatePostalCode('94107').valid).toBe(true);
    expect(validatePostalCode('94107-1234').valid).toBe(true);
    expect(validatePostalCode('SW1A 1AA').valid).toBe(true);
    expect(validatePostalCode('K1A 0B1').valid).toBe(true);
    expect(validatePostalCode('  600001  ').normalized).toBe('600001');
  });

  it('rejects empty, too-short, too-long, or symbol-containing postal codes', () => {
    expect(validatePostalCode('').valid).toBe(false);
    expect(validatePostalCode('12').valid).toBe(false);
    expect(validatePostalCode('-600001').valid).toBe(false);
    expect(validatePostalCode('600001-').valid).toBe(false);
    expect(validatePostalCode('600@01').valid).toBe(false);
    expect(validatePostalCode('1234567890123').valid).toBe(false);
  });
});

describe('Beneficiary profile & provider status schemas', () => {
  it('validates a complete beneficiary profile update payload', () => {
    const valid = beneficiaryProfileUpdateSchema.safeParse({
      fullName: 'Asha Devi',
      phone: '+91 98765 43210',
      address: '14 Shelter Road',
      city: 'Chennai',
      state: 'Tamil Nadu',
      postalCode: '600001',
    });
    expect(valid.success).toBe(true);

    const invalid = beneficiaryProfileUpdateSchema.safeParse({
      fullName: 'A',
      phone: 'bad',
      address: '12',
      city: 'C',
      state: 'S',
      postalCode: '!!',
    });
    expect(invalid.success).toBe(false);
  });

  it('validates provider verification and availability status updates', () => {
    const ok = providerStatusUpdateSchema.safeParse({
      providerId: '20000000-0000-4000-8000-000000000031',
      verificationStatus: 'verified',
      availabilityStatus: 'limited',
    });
    expect(ok.success).toBe(true);

    const missingBoth = providerStatusUpdateSchema.safeParse({
      providerId: '20000000-0000-4000-8000-000000000031',
    });
    expect(missingBoth.success).toBe(false);

    const invalidStatus = providerStatusUpdateSchema.safeParse({
      providerId: '20000000-0000-4000-8000-000000000031',
      verificationStatus: 'approved',
    });
    expect(invalidStatus.success).toBe(false);
  });

  it('validates beneficiary verification status updates strictly against pending, verified, or rejected', () => {
    for (const status of ['pending', 'verified', 'rejected'] as const) {
      const ok = beneficiaryVerificationUpdateSchema.safeParse({
        beneficiaryId: '20000000-0000-4000-8000-000000000042',
        verificationStatus: status,
      });
      expect(ok.success).toBe(true);
    }

    for (const badStatus of ['approved', 'active', 'suspended', '']) {
      const bad = beneficiaryVerificationUpdateSchema.safeParse({
        beneficiaryId: '20000000-0000-4000-8000-000000000042',
        verificationStatus: badStatus,
      });
      expect(bad.success).toBe(false);
    }
  });
});
