export const ERROR_CODES = [
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'VALIDATION_ERROR',
  'INTERNAL_ERROR',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export interface FieldError {
  field: string;
  message: string;
}

/** The only error type whose message is safe to show to a client. */
export class AppError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly validationErrors: FieldError[] = [],
  ) {
    super(message);
    this.name = 'AppError';
  }

  static unauthenticated(message = 'Please sign in to continue.') {
    return new AppError('UNAUTHENTICATED', message);
  }

  static forbidden(message = 'You do not have permission to do that.') {
    return new AppError('FORBIDDEN', message);
  }

  static notFound(entity: string) {
    return new AppError('NOT_FOUND', `${entity} was not found.`);
  }

  static validation(errors: FieldError[] | string, field = '_form') {
    const list = typeof errors === 'string' ? [{ field, message: errors }] : errors;
    return new AppError('VALIDATION_ERROR', list[0]?.message ?? 'Invalid input.', list);
  }
}
