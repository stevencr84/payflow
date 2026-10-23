import type { AuthorizationRequest } from './contracts.js';

/**
 * - approve / decline: acknowledged synchronously, outcome delivered by webhook.
 * - timeout: the call fails with a timeout, but the acquirer still approves via webhook.
 * - bad_gateway: the call fails with a 502 and the request is never processed.
 */
export type Scenario = 'approve' | 'decline' | 'timeout' | 'bad_gateway';

export type ScenarioResolver = (request: AuthorizationRequest) => Scenario;

export const SCENARIO_TEST_CARDS = {
  approve: '4242424242424242',
  decline: '4000000000000002',
  timeout: '4000000000000119',
  bad_gateway: '4000000000000507',
} as const satisfies Record<Scenario, string>;

const SCENARIO_BY_CARD_NUMBER: ReadonlyMap<string, Scenario> = new Map(
  Object.entries(SCENARIO_TEST_CARDS).map(([scenario, card]) => [card, scenario as Scenario]),
);

export const resolveScenarioByTestCard: ScenarioResolver = (request) =>
  SCENARIO_BY_CARD_NUMBER.get(request.card.number) ?? 'approve';
