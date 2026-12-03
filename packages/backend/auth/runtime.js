const express = require("express");
const session = require("express-session");
const fs = require("node:fs");
const path = require("node:path");
const mysql = require("mysql2/promise");
const knex = require("knex");
const { timingSafeEqual } = require("node:crypto");
const { proxyCredential } = require("../web-config");
const { reportCache } = require("../middlewares/report-cache");
const { createMfa } = require("./mfa");
const { createAttemptLimiter } = require("./attempts");
const { createSessionStore } = require("./mysql-store");
const { createSessionService } = require("./sessions");
const { createAccountService } = require("./accounts");
const { createAccessAdministration } = require("./access-administration");
const { createHttpSecurity, sessionOptions, authErrorHandler } = require("./http-security");
const { createAuthRouter } = require("./router");

const ACCESS_KEYS = ["AUTH_SESSION_SECRET", "AUTH_MFA_KEY"];

function derivedOrigin(env) {
  if (env.AUTH_PUBLIC_ORIGIN || !env.WEB_HOSTNAME) return null;
  const port = String(env.WEB_HTTPS_PORT || "443");
  return `https://${String(env.WEB_HOSTNAME).trim().toLowerCase()}${port === "443" ? "" : `:${port}`}`;
}

function persistAccessKeys(file, keys, names) {
  let content = "";
  try {
    content = fs.readFileSync(file, "utf8");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const lines = content.split(/\r?\n/);
  while (lines.length && lines[lines.length - 1] === "") lines.pop();
  for (const key of names) {
    const index = lines.findIndex((line) => new RegExp(`^\\s*${key}\\s*=`).test(line));
    if (index === -1) lines.push(`${key}=${keys[key]}`);
    else lines[index] = `${key}=${keys[key]}`;
  }
  fs.writeFileSync(file, `${lines.join("\n")}\n`, { mode: 0o600 });
  fs.chmodSync(file, 0o600);
}

async function ensureAccessConfiguration(env = process.env, file = path.join(process.cwd(), ".env")) {
  const origin = env.WEB_MODE === "caddy" ? derivedOrigin(env) : null;
  const names = origin ? [...ACCESS_KEYS, "AUTH_PUBLIC_ORIGIN"] : ACCESS_KEYS;
  if (names.every((key) => env[key])) return;
  const prepared = await require("../setup-config").prepareAccessConfiguration({
    ...env,
    ...(origin ? { AUTH_PUBLIC_ORIGIN: origin } : {}),
  });
  persistAccessKeys(file, prepared, names);
  for (const key of names) env[key] = prepared[key];
  console.log(`Se completó la configuración de acceso y se guardó en ${file}.`);
}

function validateAuthConfig(env) {
  const mode = env.WEB_MODE || "direct";
  if (!["caddy", "direct"].includes(mode))
    throw new Error("WEB_MODE debe ser caddy (HTTPS con proxy) o direct (HTTP en la red local).");
  if (mode === "caddy" && env.HOST !== "127.0.0.1")
    throw new Error("El acceso con Caddy requiere HOST=127.0.0.1 y un proxy HTTPS.");
  const security = createHttpSecurity({ ...env, WEB_MODE: mode });
  const mfa = createMfa(env.AUTH_MFA_KEY);
  createAttemptLimiter({ db: null, secret: env.AUTH_SESSION_SECRET });
  return { security, mfa };
}

async function createAuthRuntime({ db, env = process.env }) {
  const { security, mfa } = validateAuthConfig(env);
  const attempts = createAttemptLimiter({ db, secret: env.AUTH_SESSION_SECRET });
  const statusDb = knex({ ...db.client.config, pool: { min: 0, max: 2 }, acquireConnectionTimeout: 2000 });
  const connection = mysql.createPool({
    host: env.DATABASE_HOST,
    port: Number(env.DATABASE_PORT || 3306),
    user: env.DATABASE_USER,
    password: env.DATABASE_PASSWORD,
    database: env.DATABASE_NAME,
    charset: "UTF8_GENERAL_CI",
    connectionLimit: 4,
    queueLimit: 16,
    waitForConnections: true,
    connectTimeout: 5000,
  });
  const store = createSessionStore(connection);
  try {
    const sessions = await createSessionService({ db, statusDb, mfa, attempts });
    const accounts = await createAccountService({ db, sessions, attempts });
    const administration = await createAccessAdministration({ db, sessions });
    await store.onReady();
    const options = sessionOptions({ store, secret: env.AUTH_SESSION_SECRET, security });
    const router = express.Router();
    if (security.encrypted) {
      const expectedProxy = Buffer.from(proxyCredential(env));
      router.use((req, res, next) => {
        const received = Buffer.from(req.get("x-dmmarket-proxy") || "");
        if (received.length !== expectedProxy.length || !timingSafeEqual(received, expectedProxy)) {
          return res.status(403).json({ error: { message: "La solicitud debe pasar por el proxy HTTPS autorizado." } });
        }
        next();
      });
    } else {
      console.warn(
        "Aviso: el acceso no está cifrado (WEB_MODE=direct). Úsalo solo en una red local de confianza y valora migrar a HTTPS con Caddy.",
      );
    }
    router.use(security.transport);
    router.use("/exports/sales/dispatch", express.json({ limit: "128kb", strict: true }));
    router.use(express.json({ limit: "8kb", strict: true }));
    router.use(session(options));
    router.use(reportCache.invalidate);
    router.use("/auth", createAuthRouter({ sessions, accounts, administration, security, attempts }));
    router.use(authErrorHandler);
    let maintenance = null;
    const timer = setInterval(() => {
      if (maintenance) return;
      maintenance = (async () => {
        try {
          await attempts.pruneExpired();
          await db.raw("DELETE FROM dmmarket_auth_sessions WHERE expires < UNIX_TIMESTAMP() LIMIT 1000");
          await db.raw(
            "UPDATE dmmarket_auth_session_state SET pending_mfa_secret = NULL, pending_mfa_expires_ms = NULL WHERE pending_mfa_expires_ms < ? LIMIT 1000",
            [Date.now()],
          );
        } catch {
          console.error("No se pudo completar el mantenimiento acotado de acceso.");
        } finally {
          maintenance = null;
        }
      })();
    }, 60000);
    timer.unref();
    return {
      middleware: router,
      sessions,
      security,
      publicOrigin: env.AUTH_PUBLIC_ORIGIN || `http://127.0.0.1:${env.PORT || 8000}`,
      async close() {
        clearInterval(timer);
        await maintenance;
        await store.close();
        await connection.end();
        await statusDb.destroy();
      },
    };
  } catch (error) {
    await store.close();
    await connection.end();
    await statusDb.destroy();
    throw error;
  }
}

module.exports = { createAuthRuntime, validateAuthConfig, ensureAccessConfiguration };
