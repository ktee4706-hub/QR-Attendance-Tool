function notFoundHandler(req, res) {
  res.status(404).json({ error: `Route not found: ${req.method} ${req.originalUrl}` });
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  const statusCode = err.statusCode || (err.message && err.message.startsWith('CORS blocked') ? 403 : 500);
  const message =
    statusCode >= 500 && process.env.NODE_ENV === 'production' && !err.expose
      ? 'Internal server error'
      : err.message || 'Unexpected error occurred';

  console.error(
    `[ERROR] ${new Date().toISOString()} ${req.method} ${req.originalUrl} (${statusCode}):`,
    err.message
  );
  if (statusCode >= 500 && err.stack) {
    console.error(err.stack);
  }

  res.status(statusCode).json({ error: message });
}

module.exports = { notFoundHandler, errorHandler };
