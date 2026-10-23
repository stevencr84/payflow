import { describe, expect, it } from 'vitest';
import { DomainError, Money, isCurrency, minorUnitExponent, parseCurrency } from '../src/index.js';

describe('Money', () => {
  it.each([-1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1])(
    'rejects %s as a minor-unit amount',
    (amount) => {
      expect(() => Money.of(amount, 'GBP')).toThrow(expect.objectContaining({ code: 'invalid_amount' }));
    },
  );

  it('adds and subtracts amounts exactly in minor units', () => {
    const total = Money.of(10, 'GBP').add(Money.of(20, 'GBP'));

    expect(total.amountMinor).toBe(30);
    expect(total.subtract(Money.of(30, 'GBP')).isZero).toBe(true);
  });

  it('refuses to subtract below zero', () => {
    expect(() => Money.of(5, 'USD').subtract(Money.of(6, 'USD'))).toThrow(DomainError);
  });

  it('refuses to combine different currencies', () => {
    expect(() => Money.of(5, 'USD').add(Money.of(5, 'EUR'))).toThrow(
      expect.objectContaining({ code: 'currency_mismatch' }),
    );
  });

  it('compares by value', () => {
    expect(Money.of(100, 'JPY').equals(Money.of(100, 'JPY'))).toBe(true);
    expect(Money.of(100, 'JPY').equals(Money.of(100, 'GBP'))).toBe(false);
    expect(Money.of(101, 'JPY').isGreaterThan(Money.of(100, 'JPY'))).toBe(true);
  });
});

describe('Currency', () => {
  it('knows minor unit exponents', () => {
    expect(minorUnitExponent('GBP')).toBe(2);
    expect(minorUnitExponent('JPY')).toBe(0);
  });

  it('parses supported codes and rejects unknown ones', () => {
    expect(isCurrency('EUR')).toBe(true);
    expect(isCurrency('toString')).toBe(false);
    expect(parseCurrency('USD')).toBe('USD');
    expect(() => parseCurrency('XYZ')).toThrow(expect.objectContaining({ code: 'unsupported_currency' }));
  });
});
