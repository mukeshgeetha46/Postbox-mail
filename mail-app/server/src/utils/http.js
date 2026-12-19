class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const route = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);
const validate =
  (schema, source = "body") =>
  (req, res, next) => {
    const result = schema.safeParse(req[source]);
    if (!result.success)
      return next(
        new HttpError(
          400,
          result.error.issues
            .map((issue) => issue.path.join(".") + " " + issue.message)
            .join(", "),
        ),
      );
    req[source] = result.data;
    next();
  };
const requireRow = (result) => {
  if (!result.rowCount) throw new HttpError(404, "Resource not found");
  return result.rows[0];
};
function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);
  const status =
    error.status ||
    (error.name === "MulterError" ? 400 : error.code === "23505" ? 409 : 500);
  if (status >= 500) console.error(error);
  res
    .status(status)
    .json({
      error:
        status >= 500
          ? "An unexpected error occurred"
          : error.code === "23505"
            ? "Already exists"
            : error.message,
    });
}
module.exports = { HttpError, route, validate, requireRow, errorHandler };
