import { DomainError } from './errors.js';

export const CARD_BRANDS = ['visa', 'mastercard', 'amex', 'unknown'] as const;

export type CardBrand = (typeof CARD_BRANDS)[number];

const PAN_PATTERN = /^\d{12,19}$/;
const CARDHOLDER_NAME_MAX_LENGTH = 100;

export const passesLuhnCheck = (digits: string): boolean => {
  if (!/^\d+$/.test(digits)) {
    return false;
  }
  const checksum = Array.from(digits, Number)
    .reverse()
    .reduce((sum, digit, index) => {
      if (index % 2 === 0) {
        return sum + digit;
      }
      const doubled = digit * 2;
      return sum + (doubled > 9 ? doubled - 9 : doubled);
    }, 0);
  return checksum % 10 === 0;
};

export const detectCardBrand = (pan: string): CardBrand => {
  if (pan.startsWith('4')) return 'visa';
  if (/^3[47]/.test(pan)) return 'amex';
  if (/^(5[1-5]|2(22[1-9]|2[3-9]\d|[3-6]\d\d|7[01]\d|720))/.test(pan)) return 'mastercard';
  return 'unknown';
};

export class CardNumber {
  private constructor(readonly value: string) {}

  static parse(raw: string): CardNumber {
    const digits = raw.replace(/[\s-]/g, '');
    if (!PAN_PATTERN.test(digits) || !passesLuhnCheck(digits)) {
      throw new DomainError('invalid_card_number', 'Card number is invalid');
    }
    return new CardNumber(digits);
  }

  get last4(): string {
    return this.value.slice(-4);
  }

  get brand(): CardBrand {
    return detectCardBrand(this.value);
  }
}

export class CardExpiry {
  private constructor(
    readonly month: number,
    readonly year: number,
  ) {}

  static of(month: number, year: number): CardExpiry {
    const validMonth = Number.isInteger(month) && month >= 1 && month <= 12;
    const validYear = Number.isInteger(year) && year >= 2000 && year <= 9999;
    if (!validMonth || !validYear) {
      throw new DomainError('invalid_card_expiry', 'Card expiry must be a valid month and 4-digit year');
    }
    return new CardExpiry(month, year);
  }

  /** A card remains valid through the final instant of its expiry month (UTC). */
  isExpiredAt(now: Date): boolean {
    const firstInstantAfterExpiry = Date.UTC(this.year, this.month, 1);
    return now.getTime() >= firstInstantAfterExpiry;
  }
}

export interface CardSummary {
  readonly brand: CardBrand;
  readonly last4: string;
  readonly expiryMonth: number;
  readonly expiryYear: number;
  readonly holderName: string;
}

export interface PaymentCardInput {
  readonly number: string;
  readonly expiryMonth: number;
  readonly expiryYear: number;
  readonly cvc: string;
  readonly holderName: string;
}

/**
 * Full card credentials, valid only for the lifetime of a single authorization request.
 * Only the {@link CardSummary} may be persisted.
 */
export class PaymentCard {
  private constructor(
    readonly number: CardNumber,
    readonly expiry: CardExpiry,
    readonly cvc: string,
    readonly holderName: string,
  ) {}

  static create(input: PaymentCardInput, now: Date): PaymentCard {
    const number = CardNumber.parse(input.number);
    const expiry = CardExpiry.of(input.expiryMonth, input.expiryYear);
    if (expiry.isExpiredAt(now)) {
      throw new DomainError('card_expired', 'Card has expired');
    }
    const expectedCvcLength = number.brand === 'amex' ? 4 : 3;
    if (!new RegExp(`^\\d{${String(expectedCvcLength)}}$`).test(input.cvc)) {
      throw new DomainError('invalid_cvc', `CVC must be ${String(expectedCvcLength)} digits`);
    }
    const holderName = input.holderName.trim();
    if (holderName.length === 0 || holderName.length > CARDHOLDER_NAME_MAX_LENGTH) {
      throw new DomainError(
        'invalid_cardholder_name',
        `Cardholder name must be between 1 and ${String(CARDHOLDER_NAME_MAX_LENGTH)} characters`,
      );
    }
    return new PaymentCard(number, expiry, input.cvc, holderName);
  }

  get summary(): CardSummary {
    return {
      brand: this.number.brand,
      last4: this.number.last4,
      expiryMonth: this.expiry.month,
      expiryYear: this.expiry.year,
      holderName: this.holderName,
    };
  }
}
