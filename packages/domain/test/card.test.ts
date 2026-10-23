import { describe, expect, it } from 'vitest';
import {
  CardExpiry,
  CardNumber,
  PaymentCard,
  detectCardBrand,
  passesLuhnCheck,
  type PaymentCardInput,
} from '../src/index.js';

const NOW = new Date('2026-06-15T12:00:00Z');

const validInput = (overrides: Partial<PaymentCardInput> = {}): PaymentCardInput => ({
  number: '4242424242424242',
  expiryMonth: 12,
  expiryYear: 2030,
  cvc: '123',
  holderName: 'Ada Lovelace',
  ...overrides,
});

describe('passesLuhnCheck', () => {
  it.each(['4242424242424242', '5555555555554444', '378282246310005', '0'])('accepts %s', (pan) => {
    expect(passesLuhnCheck(pan)).toBe(true);
  });

  it.each(['4242424242424241', '1234567812345678', '42424242a4242424', ''])('rejects %s', (pan) => {
    expect(passesLuhnCheck(pan)).toBe(false);
  });
});

describe('detectCardBrand', () => {
  it.each([
    ['4242424242424242', 'visa'],
    ['5555555555554444', 'mastercard'],
    ['2221000000000009', 'mastercard'],
    ['2220000000000000', 'unknown'],
    ['378282246310005', 'amex'],
    ['6011111111111117', 'unknown'],
  ])('detects %s as %s', (pan, brand) => {
    expect(detectCardBrand(pan)).toBe(brand);
  });
});

describe('CardNumber', () => {
  it('normalises separators and exposes only the last four digits', () => {
    const number = CardNumber.parse('4242 4242-4242 4242');

    expect(number.value).toBe('4242424242424242');
    expect(number.last4).toBe('4242');
    expect(number.brand).toBe('visa');
  });

  it.each(['4242424242424241', '4242', '42424242424242424242'])('rejects %s', (pan) => {
    expect(() => CardNumber.parse(pan)).toThrow(expect.objectContaining({ code: 'invalid_card_number' }));
  });
});

describe('CardExpiry', () => {
  it('remains valid through the final instant of the expiry month', () => {
    const expiry = CardExpiry.of(6, 2026);

    expect(expiry.isExpiredAt(new Date('2026-06-30T23:59:59.999Z'))).toBe(false);
    expect(expiry.isExpiredAt(new Date('2026-07-01T00:00:00.000Z'))).toBe(true);
  });

  it('rolls over December into the next year', () => {
    const expiry = CardExpiry.of(12, 2026);

    expect(expiry.isExpiredAt(new Date('2026-12-31T23:59:59.999Z'))).toBe(false);
    expect(expiry.isExpiredAt(new Date('2027-01-01T00:00:00.000Z'))).toBe(true);
  });

  it.each([
    [0, 2030],
    [13, 2030],
    [1.5, 2030],
    [1, 30],
  ])('rejects month %s / year %s', (month, year) => {
    expect(() => CardExpiry.of(month, year)).toThrow(
      expect.objectContaining({ code: 'invalid_card_expiry' }),
    );
  });
});

describe('PaymentCard', () => {
  it('builds a summary that excludes the full PAN and CVC', () => {
    const card = PaymentCard.create(validInput({ holderName: '  Ada Lovelace ' }), NOW);

    expect(card.summary).toEqual({
      brand: 'visa',
      last4: '4242',
      expiryMonth: 12,
      expiryYear: 2030,
      holderName: 'Ada Lovelace',
    });
  });

  it('rejects an expired card', () => {
    expect(() => PaymentCard.create(validInput({ expiryMonth: 5, expiryYear: 2026 }), NOW)).toThrow(
      expect.objectContaining({ code: 'card_expired' }),
    );
  });

  it('requires a four digit CVC for amex and three otherwise', () => {
    expect(() => PaymentCard.create(validInput({ number: '378282246310005', cvc: '123' }), NOW)).toThrow(
      expect.objectContaining({ code: 'invalid_cvc' }),
    );
    expect(PaymentCard.create(validInput({ number: '378282246310005', cvc: '1234' }), NOW).cvc).toBe('1234');
    expect(() => PaymentCard.create(validInput({ cvc: '1234' }), NOW)).toThrow(
      expect.objectContaining({ code: 'invalid_cvc' }),
    );
  });

  it('rejects a blank cardholder name', () => {
    expect(() => PaymentCard.create(validInput({ holderName: '   ' }), NOW)).toThrow(
      expect.objectContaining({ code: 'invalid_cardholder_name' }),
    );
  });
});
