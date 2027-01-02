'use strict';
const { AppError } = require('../utils/errors');

function notFoundHandler(req, res) {
  res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Route not found' } });
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  if (err instanceof AppError) {
    return res.status(err.status).json({ success: false, error: { code: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) } });
  }
  if (err && err.name === 'MulterError') {
    const code = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    return res.status(code).json({ success: false, error: { code: 'UPLOAD_REJECTED', message: err.code === 'LIMIT_FILE_SIZE' ? 'File exceeds the upload size limit' : err.message } });
  }
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({ success: false, error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request body too large' } });
  }
  if (err && (err.type === 'entity.parse.failed' || err instanceof SyntaxError)) {
    return res.status(400).json({ success: false, error: { code: 'BAD_REQUEST', message: 'Malformed JSON body' } });
  }
  if (process.env.NODE_ENV !== 'test') console.error('[error]', err);
  return res.status(500).json({ success: false, error: { code: 'INTERNAL', message: 'Internal server error' } });
}
module.exports = { notFoundHandler, errorHandler };
