import type { ErrorRequestHandler, RequestHandler } from 'express';
import mongoose from 'mongoose';
import multer from 'multer';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { AppError, conflict, notFound } from '../utils/errors.js';

export const notFoundHandler: RequestHandler = (req) => {
  throw notFound(`Route ${req.method} ${req.path}`);
};

export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  if (error instanceof multer.MulterError) {
    return error.code === 'LIMIT_FILE_SIZE'
      ? new AppError(413, 'FILE_TOO_LARGE', `Files can be up to ${env.MAX_UPLOAD_MB} MB`)
      : new AppError(400, 'UPLOAD_ERROR', 'The upload could not be read');
  }
  if (error instanceof mongoose.mongo.MongoServerError && error.code === 11000) {
    return conflict('That already exists', 'DUPLICATE');
  }
  if (error instanceof mongoose.Error.ValidationError) {
    const details = Object.values(error.errors).map((issue) => ({
      path: issue.path,
      message: issue.message,
    }));
    return new AppError(422, 'VALIDATION_ERROR', 'Some values are not valid', details);
  }
  // body-parser errors: malformed JSON (400) and oversized bodies (413).
  const status = (error as { status?: number; expose?: boolean } | null)?.status;
  if (status === 413) return new AppError(413, 'BODY_TOO_LARGE', 'The request is too large');
  if (status === 400) return new AppError(400, 'BAD_REQUEST', 'The request could not be read');
  return new AppError(500, 'INTERNAL_ERROR', 'Something went wrong on our side');
}

export const errorHandler: ErrorRequestHandler = (error, req, res, next) => {
  const appError = toAppError(error);
  if (appError.status >= 500) (req.log ?? logger).error({ err: error }, 'Request failed');
  if (res.headersSent) {
    next(error);
    return;
  }
  res.status(appError.status).json({
    success: false,
    error: {
      code: appError.code,
      message: appError.message,
      ...(appError.details ? { details: appError.details } : {}),
      requestId: req.id,
    },
  });
};
