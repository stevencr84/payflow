import { DomainError } from '@payflow/domain';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { ZodError } from 'zod';
import { PaymentNotFoundError, PaymentVersionConflictError } from '../application/errors.js';
import { HttpError } from './http-error.js';

export interface ErrorBody {
  readonly error: {
    readonly code: string;
    readonly message: string;
    readonly details?: readonly { readonly path: string; readonly message: string }[];
  };
}

interface ErrorResponse {
  readonly statusCode: number;
  readonly body: ErrorBody;
}

const hasClientErrorStatus = (error: unknown): error is Error & { statusCode: number; code?: string } =>
  error instanceof Error &&
  'statusCode' in error &&
  typeof error.statusCode === 'number' &&
  error.statusCode >= 400 &&
  error.statusCode < 500;

export const toErrorResponse = (error: unknown): ErrorResponse => {
  if (error instanceof ZodError) {
    return {
      statusCode: 400,
      body: {
        error: {
          code: 'validation_failed',
          message: 'The request is invalid',
          details: error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
        },
      },
    };
  }
  if (error instanceof DomainError) {
    return { statusCode: 422, body: { error: { code: error.code, message: error.message } } };
  }
  if (error instanceof PaymentNotFoundError) {
    return { statusCode: 404, body: { error: { code: 'payment_not_found', message: error.message } } };
  }
  if (error instanceof PaymentVersionConflictError) {
    return {
      statusCode: 409,
      body: { error: { code: 'payment_modified_concurrently', message: error.message } },
    };
  }
  if (error instanceof HttpError) {
    return { statusCode: error.statusCode, body: { error: { code: error.code, message: error.message } } };
  }
  if (hasClientErrorStatus(error)) {
    return {
      statusCode: error.statusCode,
      body: { error: { code: error.code ?? 'bad_request', message: error.message } },
    };
  }
  return {
    statusCode: 500,
    body: { error: { code: 'internal_error', message: 'An unexpected error occurred' } },
  };
};

export const handleError = (error: unknown, request: FastifyRequest, reply: FastifyReply): FastifyReply => {
  const { statusCode, body } = toErrorResponse(error);
  if (statusCode >= 500) {
    request.log.error({ err: error }, 'Unhandled error');
  }
  return reply.status(statusCode).send(body);
};
