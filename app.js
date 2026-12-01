const express = require("express");
const app = express();
const cors = require("cors");
const helmet = require("helmet");
const cookieParser = require("cookie-parser");
const pinoHttp = require("pino-http");

require("dotenv/config");

const logger = require("./functions/logger");
const { clientIp } = require("./middlewares/client-ip");
const { originMatcher } = require("./middlewares/cors-origins");
const { documentUpload } = require("./middlewares/upload");
const { getPrisma } = require("./db/prisma");
const { scheduleStalePurge } = require("./functions/phoneUpload");

// Safety net: Express 4 does not forward rejections from async route handlers to the
// error handler, so one stray rejection would otherwise crash the process. Log and
// keep serving; the client request that triggered it still fails on its own.
process.on("unhandledRejection", (err) => logger.error({ err }, "unhandledRejection"));
process.on("uncaughtException", (err) => logger.error({ err }, "uncaughtException"));

app.set("trust proxy", 1); // behind Azure's proxy: needed for secure cookies + real client IP
app.use(clientIp); // the visitor's IP when the request comes through the Pages proxy

app.use(helmet());
app.use(pinoHttp({ logger, serializers: { req: logger.requestSerializer } }));
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true, limit: "1mb" }));
app.use(cookieParser());

// CORS: explicit allowlist + credentials (cookies). Replaces origin:"*" (§4.1).
const isAllowedOrigin = originMatcher(process.env.CORS_ORIGINS);

app.use(
  cors({
    origin(origin, callback) {
      // Allow same-origin / server-to-server (no Origin header) and allowlisted origins.
      if (!origin || isAllowedOrigin(origin)) return callback(null, true);
      return callback(new Error("Origen no permitido por CORS"));
    },
    credentials: true,
    allowedHeaders: ["Content-Type", "X-CSRF-Token", "X-Verifier-Key"],
  })
);
// After CORS, so a 413 for a too-large upload carries the CORS headers and the browser can read it.
app.use(documentUpload);

// Import routes
const inscripcionRoutes = require("./routes/inscripcion");
const adminRoutes = require("./routes/admin");
const usuarioRoutes = require("./routes/usuario");
const emailVerificationRoutes = require("./routes/emailVerification");
const movilRoutes = require("./routes/movil");

// MIDDLEWAREs
app.use("/admin", adminRoutes);
app.use("/inscripcion", inscripcionRoutes);
app.use("/usuario", usuarioRoutes);
app.use("/emailVerification", emailVerificationRoutes);
app.use("/movil", movilRoutes);

// ROUTES
app.get("/", (req, res) => {
  res.send("We are on home guys!!!");
});

app.get("/health", (req, res) => {
  res.json({ status: "ok" });
});

// 404
app.use((req, res) => {
  res.status(404).json({ message: "No encontrado" });
});

// Central error handler: log details server-side, return a generic message (§4.5).
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (req.log) req.log.error({ err }, "unhandled error");
  else logger.error({ err }, "unhandled error");
  if (err && err.message && err.message.includes("CORS")) {
    return res.status(403).json({ message: "Origen no permitido" });
  }
  res.status(500).json({ message: "Error interno del servidor" });
});

// Connecting to the Postgres database (DATABASE_URL). The schema is applied by
// `prisma migrate deploy` before the server starts (see Dockerfile). Prisma reconnects on
// its own; queries fail with a 500 while the database is unreachable.
getPrisma()
  .$connect()
  .then(() => logger.info("Connected to DB"))
  .catch((err) => logger.error({ code: err.errorCode || err.code || err.name }, "DB connection failed"));

scheduleStalePurge();

app.listen(process.env.PORT || 3001, () => {
  logger.info(`Server listening on ${process.env.PORT || 3001}`);
});

module.exports = app;
