export interface FieldError {
  path: string;
  message: string;
}

/** An expected failure with a message that is safe to show to the user. */
export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: FieldError[],
  ) {
    super(message);
  }
}

export const badRequest = (message: string, code = 'BAD_REQUEST') => new AppError(400, code, message);
export const unauthorized = (message = 'Please sign in again', code = 'UNAUTHORIZED') =>
  new AppError(401, code, message);
export const forbidden = (message: string, code = 'FORBIDDEN') => new AppError(403, code, message);
/** Also used when a resource belongs to someone else, so ids cannot be probed. */
export const notFound = (what: string) => new AppError(404, 'NOT_FOUND', `${what} not found`);
export const conflict = (message: string, code = 'CONFLICT') => new AppError(409, code, message);
export const unprocessable = (message: string, path?: string) =>
  new AppError(422, 'VALIDATION_ERROR', message, path ? [{ path, message }] : undefined);
export const aiUnavailable = (message = 'AI features are not available right now') =>
  new AppError(503, 'AI_UNAVAILABLE', message);

/** A processing failure that will not succeed on retry, such as an encrypted PDF. */
export class PermanentJobError extends Error {}
