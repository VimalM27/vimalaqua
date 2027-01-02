'use strict';
class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}
const badRequest = (m, d) => new AppError(400, 'BAD_REQUEST', m, d);
const unauthorized = (m = 'Authentication required') => new AppError(401, 'UNAUTHORIZED', m);
const forbidden = (m = 'You do not have permission to do this') => new AppError(403, 'FORBIDDEN', m);
const notFound = (m = 'Resource not found') => new AppError(404, 'NOT_FOUND', m);
const conflict = (m, d) => new AppError(409, 'CONFLICT', m, d);
const quotaExceeded = (m) => new AppError(402, 'QUOTA_EXCEEDED', m);
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
module.exports = { AppError, badRequest, unauthorized, forbidden, notFound, conflict, quotaExceeded, asyncHandler };
