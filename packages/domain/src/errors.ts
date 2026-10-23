export type DomainErrorCode =
  | 'invalid_amount'
  | 'unsupported_currency'
  | 'currency_mismatch'
  | 'invalid_card_number'
  | 'invalid_card_expiry'
  | 'card_expired'
  | 'invalid_cvc'
  | 'invalid_cardholder_name'
  | 'invalid_state_transition'
  | 'refund_exceeds_captured_amount';

export class DomainError extends Error {
  constructor(
    readonly code: DomainErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'DomainError';
  }
}
