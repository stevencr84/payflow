export interface AuthorizationRequest {
  /** The gateway's own payment id, echoed back on webhooks. */
  readonly paymentReference: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly card: {
    readonly number: string;
    readonly expiryMonth: number;
    readonly expiryYear: number;
    readonly cvc: string;
    readonly holderName: string;
  };
}

/** The synchronous response only acknowledges receipt; the outcome arrives by webhook. */
export interface AuthorizationAck {
  readonly acquirerReference: string;
  readonly status: 'pending';
}

export const WEBHOOK_EVENT_TYPES = ['authorization.approved', 'authorization.declined'] as const;

export type WebhookEventType = (typeof WEBHOOK_EVENT_TYPES)[number];

export interface AuthorizationWebhookEvent {
  readonly eventId: string;
  readonly type: WebhookEventType;
  readonly paymentReference: string;
  readonly acquirerReference: string;
  readonly declineReason?: string;
  readonly occurredAt: string;
}

export class AcquirerTimeoutError extends Error {
  constructor(paymentReference: string) {
    super(`Acquirer did not respond in time for payment ${paymentReference}`);
    this.name = 'AcquirerTimeoutError';
  }
}

export class AcquirerBadGatewayError extends Error {
  readonly statusCode = 502;

  constructor(paymentReference: string) {
    super(`Acquirer returned 502 Bad Gateway for payment ${paymentReference}`);
    this.name = 'AcquirerBadGatewayError';
  }
}
