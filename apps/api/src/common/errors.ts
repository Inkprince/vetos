import { HttpException } from '@nestjs/common';
import { AppError, type ErrorCode, type FieldError } from '@vetos/utils';
import type { JsonLogger } from '@vetos/utils/server';
import { GraphQLError, type GraphQLFormattedError } from 'graphql';

const CLIENT_CODES = new Set([
  'GRAPHQL_PARSE_FAILED',
  'GRAPHQL_VALIDATION_FAILED',
  'BAD_USER_INPUT',
  'OPERATION_RESOLUTION_FAILURE',
]);

/** Expected errors keep their message. Everything else is logged in full and hidden from the client. */
export function createErrorFormatter(logger: JsonLogger) {
  return (formatted: GraphQLFormattedError, error: unknown): GraphQLFormattedError => {
    const original = error instanceof GraphQLError ? (error.originalError ?? error) : error;
    const build = (
      message: string,
      code: ErrorCode,
      validationErrors?: FieldError[],
    ): GraphQLFormattedError => ({
      message,
      ...(formatted.path ? { path: formatted.path } : {}),
      extensions: { code, ...(validationErrors?.length ? { validationErrors } : {}) },
    });
    if (original instanceof AppError) {
      return build(original.message, original.code, original.validationErrors);
    }
    const code = formatted.extensions?.['code'];
    if (typeof code === 'string' && CLIENT_CODES.has(code))
      return build(formatted.message, 'VALIDATION_ERROR');
    if (original instanceof HttpException && original.getStatus() < 500) {
      return build(
        original.message,
        original.getStatus() === 404 ? 'NOT_FOUND' : 'VALIDATION_ERROR',
      );
    }
    logger.error('graphql.error', { path: formatted.path?.join('.'), error: original });
    return build('Something went wrong on our side. Please try again.', 'INTERNAL_ERROR');
  };
}
