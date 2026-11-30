import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  Inject,
} from '@nestjs/common';
import { AppError, type ErrorCode } from '@vetos/utils';
import type { JsonLogger } from '@vetos/utils/server';
import type { Response } from 'express';
import { LOGGER } from './tokens';

const STATUS: Record<ErrorCode, number> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  VALIDATION_ERROR: 400,
  INTERNAL_ERROR: 500,
};

/**
 * Replaces Nest's default handler, which prints raw errors (and so personal data) to the console.
 * GraphQL errors go to the error formatter; HTTP errors are logged here, redacted.
 */
@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  constructor(@Inject(LOGGER) private readonly logger: JsonLogger) {}

  catch(error: unknown, host: ArgumentsHost): unknown {
    if (host.getType<string>() === 'graphql') return error;
    const res = host.switchToHttp().getResponse<Response>();
    if (error instanceof AppError) {
      res.status(STATUS[error.code]).json({ code: error.code, message: error.message });
    } else if (error instanceof HttpException && error.getStatus() < 500) {
      res.status(error.getStatus()).json({ message: error.message });
    } else {
      this.logger.error('http.error', { error });
      res
        .status(500)
        .json({ code: 'INTERNAL_ERROR', message: 'Something went wrong on our side.' });
    }
    return undefined;
  }
}
