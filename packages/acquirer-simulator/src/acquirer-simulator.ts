import { randomUUID } from 'node:crypto';
import {
  AcquirerBadGatewayError,
  AcquirerTimeoutError,
  type AuthorizationAck,
  type AuthorizationRequest,
  type AuthorizationWebhookEvent,
} from './contracts.js';
import { resolveScenarioByTestCard, type Scenario, type ScenarioResolver } from './scenarios.js';
import { WEBHOOK_SIGNATURE_HEADER, signWebhookPayload } from './webhook-signature.js';

export interface WebhookDelivery {
  readonly body: string;
  readonly headers: Readonly<Record<string, string>>;
}

/** Delivers a signed webhook; must reject when the receiver does not acknowledge it. */
export type WebhookTransport = (delivery: WebhookDelivery) => Promise<void>;

export interface AcquirerSimulatorOptions {
  readonly webhookSecret: string;
  readonly deliverWebhook: WebhookTransport;
  readonly latencyMs?: number;
  readonly webhookDelayMs?: number;
  readonly maxDeliveryAttempts?: number;
  readonly resolveScenario?: ScenarioResolver;
  readonly generateId?: () => string;
  readonly now?: () => Date;
}

export interface FailedWebhookDelivery {
  readonly event: AuthorizationWebhookEvent;
  readonly error: unknown;
}

const DECLINE_REASON = 'card_declined';

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export class AcquirerSimulator {
  private readonly inFlightDeliveries = new Set<Promise<void>>();
  private readonly failures: FailedWebhookDelivery[] = [];
  private readonly latencyMs: number;
  private readonly webhookDelayMs: number;
  private readonly maxDeliveryAttempts: number;
  private readonly resolveScenario: ScenarioResolver;
  private readonly generateId: () => string;
  private readonly now: () => Date;

  constructor(private readonly options: AcquirerSimulatorOptions) {
    this.latencyMs = options.latencyMs ?? 0;
    this.webhookDelayMs = options.webhookDelayMs ?? 0;
    this.maxDeliveryAttempts = options.maxDeliveryAttempts ?? 3;
    this.resolveScenario = options.resolveScenario ?? resolveScenarioByTestCard;
    this.generateId = options.generateId ?? randomUUID;
    this.now = options.now ?? (() => new Date());
  }

  get failedDeliveries(): readonly FailedWebhookDelivery[] {
    return this.failures;
  }

  async authorize(request: AuthorizationRequest): Promise<AuthorizationAck> {
    await sleep(this.latencyMs);
    const scenario = this.resolveScenario(request);
    if (scenario === 'bad_gateway') {
      throw new AcquirerBadGatewayError(request.paymentReference);
    }
    const acquirerReference = `acq_${this.generateId()}`;
    this.scheduleOutcome(request, acquirerReference, scenario);
    if (scenario === 'timeout') {
      throw new AcquirerTimeoutError(request.paymentReference);
    }
    return { acquirerReference, status: 'pending' };
  }

  /** Resolves once every scheduled webhook has been delivered or has exhausted its retries. */
  async whenIdle(): Promise<void> {
    while (this.inFlightDeliveries.size > 0) {
      await Promise.allSettled([...this.inFlightDeliveries]);
    }
  }

  private scheduleOutcome(
    request: AuthorizationRequest,
    acquirerReference: string,
    scenario: Exclude<Scenario, 'bad_gateway'>,
  ): void {
    const delivery = this.deliverWithRetries(() =>
      this.buildEvent(request.paymentReference, acquirerReference, scenario),
    ).finally(() => this.inFlightDeliveries.delete(delivery));
    this.inFlightDeliveries.add(delivery);
  }

  private buildEvent(
    paymentReference: string,
    acquirerReference: string,
    scenario: Exclude<Scenario, 'bad_gateway'>,
  ): AuthorizationWebhookEvent {
    const base = {
      eventId: `evt_${this.generateId()}`,
      paymentReference,
      acquirerReference,
      occurredAt: this.now().toISOString(),
    };
    return scenario === 'decline'
      ? { ...base, type: 'authorization.declined', declineReason: DECLINE_REASON }
      : { ...base, type: 'authorization.approved' };
  }

  private async deliverWithRetries(createEvent: () => AuthorizationWebhookEvent): Promise<void> {
    await sleep(this.webhookDelayMs);
    const event = createEvent();
    const body = JSON.stringify(event);
    const headers = {
      'content-type': 'application/json',
      [WEBHOOK_SIGNATURE_HEADER]: signWebhookPayload(body, this.options.webhookSecret),
    };
    for (let attempt = 1; ; attempt++) {
      try {
        await this.options.deliverWebhook({ body, headers });
        return;
      } catch (error) {
        if (attempt >= this.maxDeliveryAttempts) {
          this.failures.push({ event, error });
          return;
        }
        await sleep(this.webhookDelayMs);
      }
    }
  }
}
