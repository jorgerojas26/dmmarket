const session = require("express-session");
const { networkInterfaces } = require("node:os");
const { randomBytes } = require("node:crypto");
const NEXT_SESSION_ID = Symbol("nextSessionId");

function newSessionId() {
  return randomBytes(24).toString("base64url");
}

async function replaceSession(req, sid) {
  if (typeof sid !== "string" || !/^[a-zA-Z0-9_-]{32}$/.test(sid))
    throw new TypeError("El identificador de sesión no es válido.");
  req[NEXT_SESSION_ID] = sid;
  try {
    await new Promise((resolve, reject) => req.session.regenerate((error) => (error ? reject(error) : resolve())));
  } finally {
    delete req[NEXT_SESSION_ID];
  }
}
const { csrfSync } = require("csrf-sync");

const ABSOLUTE_SESSION_MS = 12 * 60 * 60 * 1000;
const IDLE_SESSION_MS = 30 * 60 * 1000;
const RECENT_AUTH_MS = 15 * 60 * 1000;
const RECENT_AUTH_MONEY_MS = 30 * 60 * 1000;
const MFA_ENROLLMENT_MS = 30 * 60 * 1000;

function canonicalOrigin(value, protocols = ["https:"]) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new TypeError("El origen público de acceso no es válido.");
  }
  if (!protocols.includes(url.protocol) || url.origin !== value) {
    throw new TypeError("El origen público debe ser HTTPS, sin ruta, credenciales ni barra final.");
  }
  return url;
}

function hostEntry(address, port) {
  return address.includes(":") ? `[${address}]:${port}` : `${address}:${port}`;
}

function localHosts(port, hostname) {
  const hosts = new Set([hostEntry("127.0.0.1", port), `localhost:${port}`, hostEntry("::1", port)]);
  for (const entry of Object.values(networkInterfaces()).flat())
    if (entry?.address && !entry.address.includes("%")) hosts.add(hostEntry(entry.address, port).toLowerCase());
  if (hostname) hosts.add(`${String(hostname).trim().toLowerCase()}:${port}`);
  if (Number(port) === 80) for (const host of [...hosts]) hosts.add(host.replace(/:80$/, ""));
  return hosts;
}

function sessionOptions({ store, secret, security }) {
  if (!store || store instanceof session.MemoryStore || !(store instanceof session.Store)) {
    throw new TypeError("Se requiere un store persistente de express-session validado.");
  }
  if (typeof secret !== "string") throw new TypeError("Falta el secreto de sesión.");
  const bytes = Buffer.from(secret, "base64");
  if (bytes.length < 32 || bytes.toString("base64") !== secret) {
    throw new TypeError("El secreto de sesión debe contener al menos 32 bytes aleatorios en Base64 canónico.");
  }
  return {
    name: security.cookieName,
    genid: (req) => req[NEXT_SESSION_ID] || newSessionId(),
    secret,
    store,
    resave: false,
    saveUninitialized: false,
    rolling: false,
    cookie: { ...security.cookieOptions, maxAge: ABSOLUTE_SESSION_MS },
  };
}

function trustLocalProxy(address, hop) {
  return hop === 0 && ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(address);
}

function createHttpSecurity(env) {
  const encrypted = env.WEB_MODE === "caddy";
  const url = encrypted ? canonicalOrigin(env.AUTH_PUBLIC_ORIGIN) : null;
  const hosts = encrypted ? new Set([url.host]) : localHosts(env.PORT || 80, env.WEB_HOSTNAME);
  const csrf = csrfSync({ getTokenFromRequest: (req) => req.get("x-csrf-token"), size: 32 });
  const forbidden = (res) => res.status(403).json({ error: { message: "La solicitud de acceso no está autorizada." } });
  return Object.freeze({
    encrypted,
    cookieName: encrypted ? "__Host-dmmarket.sid" : "dmmarket.sid",
    cookieOptions: { path: "/", httpOnly: true, secure: encrypted, sameSite: "lax" },
    transport(req, res, next) {
      res.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff" });
      const host = String(req.get("host") || "").toLowerCase();
      if (!hosts.has(host)) return forbidden(res);
      if (encrypted && !req.secure) return forbidden(res);
      if (req.get("sec-fetch-site") === "cross-site") return forbidden(res);
      const origin = req.get("origin");
      if (!["GET", "HEAD", "OPTIONS"].includes(req.method) && origin !== `${encrypted ? "https" : "http"}://${host}`)
        return forbidden(res);
      next();
    },
    issueCsrfToken(req) {
      return csrf.generateToken(req);
    },
    csrfProtection(req, res, next) {
      csrf.csrfSynchronisedProtection(req, res, (error) => {
        if (error === csrf.invalidCsrfTokenError) return forbidden(res);
        next(error);
      });
    },
  });
}

function authErrorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);
  const messages = {
    400: "La solicitud de acceso no es válida.",
    401: "La sesión o las credenciales no son válidas.",
    403: "Acceso no permitido.",
    404: "El recurso de acceso no está disponible.",
    409: "La operación de acceso no se puede completar en el estado actual.",
    413: "La solicitud excede el tamaño permitido.",
    415: "El formato de la solicitud no está permitido.",
    429: "Demasiados intentos de acceso. Vuelve a intentarlo más tarde.",
  };
  const temporaryCredentialMessage =
    "La contraseña temporal venció. Pide a un administrador que restablezca tu acceso.";
  const mfaEnrollmentExpiredMessage = "La configuración MFA venció. Genera una nueva.";
  const exposedCodes = {
    RECENT_AUTH_REQUIRED: 403,
    CXC_SCHEMA_UNAVAILABLE: 503,
    CXC_REFERENCE_IN_USE: 409,
    TEMPORARY_CREDENTIAL_EXPIRED: 401,
    SESSION_IDLE_EXPIRED: 401,
    SESSION_ABSOLUTE_EXPIRED: 401,
    SESSION_REVOKED: 401,
    SESSION_CREDENTIALS_RESET: 401,
    SESSION_ACCOUNT_CHANGED: 401,
    MFA_ENROLLMENT_EXPIRED: 403,
  };
  const exposedMessages = {
    CXC_REFERENCE_IN_USE: "Esa referencia ya está registrada en otro abono.",
  };
  const knownStatus = Object.hasOwn(messages, error.status);
  const status = knownStatus ? Number(error.status) : 503;
  if (!knownStatus && error.status !== 503) {
    const route = Array.isArray(req.route?.path) ? req.route.path[0] : req.route?.path;
    const types = [
      "Error",
      "TypeError",
      "RangeError",
      "ReferenceError",
      "SyntaxError",
      "URIError",
      "EvalError",
      "KnexTimeoutError",
    ];
    console.error(
      JSON.stringify({
        event: "api.request_failed",
        method: ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS", "CONNECT", "TRACE"].includes(req.method)
          ? req.method
          : "UNKNOWN",
        route: typeof route === "string" ? route : undefined,
        status,
        error: {
          type: types.includes(error.name) ? error.name : "Error",
          code:
            typeof error.code === "string" && /^(?:ER_|ERR_|E[A-Z])[A-Z0-9_]{1,60}$/.test(error.code)
              ? error.code
              : undefined,
          errno: Number.isSafeInteger(error.errno) ? error.errno : undefined,
        },
      }),
    );
  }
  res.set("Cache-Control", "no-store");
  if (
    status === 429 ||
    (status === 503 && Number.isSafeInteger(error.retryAfterSeconds) && error.retryAfterSeconds > 0)
  ) {
    const seconds =
      Number.isSafeInteger(error.retryAfterSeconds) && error.retryAfterSeconds > 0 ? error.retryAfterSeconds : 1;
    res.set("Retry-After", String(seconds));
  }
  const code = exposedCodes[error.code] === status ? error.code : null;
  const reference =
    code === "CXC_REFERENCE_IN_USE" && typeof error.reference?.id === "string" && error.reference.id
      ? {
          id: error.reference.id,
          state: typeof error.reference.state === "string" ? error.reference.state : null,
        }
      : null;
  return res.status(status).json({
    error: {
      message:
        code === "TEMPORARY_CREDENTIAL_EXPIRED"
          ? temporaryCredentialMessage
          : code === "MFA_ENROLLMENT_EXPIRED"
            ? mfaEnrollmentExpiredMessage
            : exposedMessages[code] || messages[status] || "El servicio de acceso no está disponible.",
      ...(code ? { code } : {}),
      ...(reference ? { reference } : {}),
    },
  });
}

module.exports = {
  newSessionId,
  replaceSession,
  authErrorHandler,
  ABSOLUTE_SESSION_MS,
  IDLE_SESSION_MS,
  RECENT_AUTH_MS,
  RECENT_AUTH_MONEY_MS,
  MFA_ENROLLMENT_MS,
  createHttpSecurity,
  sessionOptions,
  trustLocalProxy,
};
