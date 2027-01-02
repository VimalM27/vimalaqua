'use strict';
const { badRequest } = require('../utils/errors');

// validate({ body, query, params }) with zod schemas; parsed values replace the originals.
const validate = (schemas) => (req, res, next) => {
  for (const part of ['params', 'query', 'body']) {
    if (!schemas[part]) continue;
    const r = schemas[part].safeParse(req[part] || {});
    if (!r.success) {
      return next(badRequest('Validation failed', r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }))));
    }
    req[part] = r.data;
  }
  next();
};
module.exports = { validate };
