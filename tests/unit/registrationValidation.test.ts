import { describe, expect, it } from 'vitest';
import {
  completeOAuthProfileSchema,
  extractFieldErrors,
  registrationSchema,
} from '../../src/utils/registrationValidation';

const VALID_PROVIDER_PAYLOAD = {
  role: 'provider',
  fullName: 'Amina Al-Mansoor',
  phone: '+1 (555) 234-5678',
  email: 'amina@reliefpartner.org',
  password: 'SafePassword1',
  organisationName: 'Community Aid Network',
  address: '124 Relief Way',
  city: 'Portland',
  state: 'Oregon',
  postalCode: '97204',
  latitude: 45.5152,
  longitude: -122.6784,
};

const VALID_BENEFICIARY_MINIMAL = {
  role: 'beneficiary',
  fullName: 'Daniel Okafor',
  phone: '+44 20 7946 0958',
  email: 'daniel.okafor@example.com',
  password: 'StrongPassword9',
  address: '',
  city: '',
  state: '',
  postalCode: '',
};

describe('Registration validation schema', () => {
  it('accepts a valid provider registration with full location and coordinates', () => {
    const result = registrationSchema.safeParse(VALID_PROVIDER_PAYLOAD);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.role).toBe('provider');
      expect(result.data.organisationName).toBe('Community Aid Network');
      expect(result.data.postalCode).toBe('97204');
      expect(result.data.latitude).toBe(45.5152);
      expect(result.data.longitude).toBe(-122.6784);
    }
  });

  it('accepts a valid beneficiary registration with empty optional address fields', () => {
    const result = registrationSchema.safeParse(VALID_BENEFICIARY_MINIMAL);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.role).toBe('beneficiary');
      expect(result.data.address).toBeUndefined();
      expect(result.data.postalCode).toBeUndefined();
    }
  });

  it('explicitly rejects admin role regardless of casing', () => {
    for (const attemptedRole of ['admin', 'ADMIN', ' Admin ']) {
      const result = registrationSchema.safeParse({
        ...VALID_PROVIDER_PAYLOAD,
        role: attemptedRole,
      });
      expect(result.success).toBe(false);
      if (!result.success) {
        const errors = extractFieldErrors(result.error);
        expect(errors.role).toMatch(/Administrator accounts cannot be created/i);
      }
    }
  });

  it('rejects unknown or empty roles', () => {
    for (const attemptedRole of ['coordinator', 'superuser', '']) {
      const result = registrationSchema.safeParse({
        ...VALID_BENEFICIARY_MINIMAL,
        role: attemptedRole,
      });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(extractFieldErrors(result.error).role).toBeTruthy();
      }
    }
  });

  it('rejects invalid postal codes', () => {
    for (const badPostal of ['12', '!!!', '12345678901234', '<script>', '-1234']) {
      const result = registrationSchema.safeParse({
        ...VALID_PROVIDER_PAYLOAD,
        postalCode: badPostal,
      });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(extractFieldErrors(result.error).postalCode).toMatch(/Postal code/i);
      }
    }
  });

  it('accepts international alphanumeric postal codes', () => {
    for (const goodPostal of ['97204', 'SW1A 1AA', 'K1A-0B1', '560001']) {
      const result = registrationSchema.safeParse({
        ...VALID_PROVIDER_PAYLOAD,
        postalCode: goodPostal,
      });
      expect(result.success).toBe(true);
    }
  });

  it('rejects out-of-range latitude and longitude coordinates', () => {
    const tooNorth = registrationSchema.safeParse({
      ...VALID_PROVIDER_PAYLOAD,
      latitude: 90.01,
    });
    expect(tooNorth.success).toBe(false);
    if (!tooNorth.success) {
      expect(extractFieldErrors(tooNorth.error).latitude).toMatch(/between -90 and 90/i);
    }

    const tooSouth = registrationSchema.safeParse({
      ...VALID_PROVIDER_PAYLOAD,
      latitude: -91,
    });
    expect(tooSouth.success).toBe(false);

    const tooEast = registrationSchema.safeParse({
      ...VALID_PROVIDER_PAYLOAD,
      longitude: 180.5,
    });
    expect(tooEast.success).toBe(false);
    if (!tooEast.success) {
      expect(extractFieldErrors(tooEast.error).longitude).toMatch(/between -180 and 180/i);
    }

    const tooWest = registrationSchema.safeParse({
      ...VALID_PROVIDER_PAYLOAD,
      longitude: -181,
    });
    expect(tooWest.success).toBe(false);
  });

  it('requires latitude and longitude to be provided together when used', () => {
    const latOnly = registrationSchema.safeParse({
      ...VALID_BENEFICIARY_MINIMAL,
      latitude: 12.97,
    });
    expect(latOnly.success).toBe(false);
    if (!latOnly.success) {
      expect(extractFieldErrors(latOnly.error).longitude).toMatch(/provided together/i);
    }
  });

  it('rejects weak passwords, invalid emails, and malformed phone numbers', () => {
    const result = registrationSchema.safeParse({
      ...VALID_PROVIDER_PAYLOAD,
      email: 'not-an-email',
      phone: 'abc',
      password: 'onlyletters',
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = extractFieldErrors(result.error);
      expect(errors.email).toBeTruthy();
      expect(errors.phone).toBeTruthy();
      expect(errors.password).toBeTruthy();
    }
  });

  it('validates OAuth profile completion schema and rejects admin role', () => {
    const adminAttempt = completeOAuthProfileSchema.safeParse({
      role: 'admin',
      fullName: 'Fake Admin',
      phone: '+1 555 010 2020',
    });
    expect(adminAttempt.success).toBe(false);

    const validProvider = completeOAuthProfileSchema.safeParse({
      role: 'provider',
      fullName: 'Sara Morales',
      phone: '+1 555 010 2020',
      organisationName: 'Harbor Relief',
      postalCode: '98101',
    });
    expect(validProvider.success).toBe(true);
  });
});
