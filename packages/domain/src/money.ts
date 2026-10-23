import { DomainError } from './errors.js';

export const SUPPORTED_CURRENCIES = ['EUR', 'GBP', 'USD', 'JPY'] as const;

export type Currency = (typeof SUPPORTED_CURRENCIES)[number];

const MINOR_UNIT_EXPONENTS: Readonly<Record<Currency, number>> = {
  EUR: 2,
  GBP: 2,
  USD: 2,
  JPY: 0,
};

export const isCurrency = (code: string): code is Currency =>
  (SUPPORTED_CURRENCIES as readonly string[]).includes(code);

export const parseCurrency = (code: string): Currency => {
  if (!isCurrency(code)) {
    throw new DomainError('unsupported_currency', `Currency "${code}" is not supported`);
  }
  return code;
};

export const minorUnitExponent = (currency: Currency): number => MINOR_UNIT_EXPONENTS[currency];

/**
 * An immutable, non-negative amount held as an integer count of the currency's minor unit
 * (e.g. pence for GBP, yen for JPY) so that arithmetic is exact.
 */
export class Money {
  private constructor(
    readonly amountMinor: number,
    readonly currency: Currency,
  ) {}

  static of(amountMinor: number, currency: Currency): Money {
    if (!Number.isSafeInteger(amountMinor) || amountMinor < 0) {
      throw new DomainError(
        'invalid_amount',
        `Amount must be a non-negative safe integer in minor units, got ${String(amountMinor)}`,
      );
    }
    return new Money(amountMinor, currency);
  }

  static zero(currency: Currency): Money {
    return new Money(0, currency);
  }

  get isZero(): boolean {
    return this.amountMinor === 0;
  }

  add(other: Money): Money {
    this.assertSameCurrency(other);
    return Money.of(this.amountMinor + other.amountMinor, this.currency);
  }

  subtract(other: Money): Money {
    this.assertSameCurrency(other);
    return Money.of(this.amountMinor - other.amountMinor, this.currency);
  }

  isGreaterThan(other: Money): boolean {
    this.assertSameCurrency(other);
    return this.amountMinor > other.amountMinor;
  }

  equals(other: Money): boolean {
    return this.currency === other.currency && this.amountMinor === other.amountMinor;
  }

  toString(): string {
    return `${String(this.amountMinor)} ${this.currency} (minor units)`;
  }

  private assertSameCurrency(other: Money): void {
    if (other.currency !== this.currency) {
      throw new DomainError('currency_mismatch', `Cannot combine ${this.currency} with ${other.currency}`);
    }
  }
}
