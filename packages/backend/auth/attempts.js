const { createHmac } = require("node:crypto");
const { isIP } = require("node:net");
const { appendEvent } = require("./identity");

const ATTEMPT_WINDOW_MS = 15 * 60 * 1000;
const ACCOUNT_ATTEMPTS = 10;
const SOURCE_ATTEMPTS = 300;

function invalidSource() {
  const error = new Error("La solicitud de acceso no es válida.");
  error.status = 400;
  return error;
}

function normalizeSource(value) {
  if (typeof value !== "string" || value.length > 80 || value.includes("%") || !isIP(value)) throw invalidSource();
  if (isIP(value) === 4) return value;
  const normalized = new URL(`http://[${value}]/`).hostname.slice(1, -1);
  const mapped = /^::ffff:([0-9a-f]+):([0-9a-f]+)$/.exec(normalized);
  if (!mapped) return normalized;
  const high = Number.parseInt(mapped[1], 16);
  const low = Number.parseInt(mapped[2], 16);
  return [high >> 8, high & 255, low >> 8, low & 255].join(".");
}

function requestSource(req) {
  return normalizeSource(req.ip);
}

function userAccount(userId) {
  return `user:${userId}`;
}

function loginAccount(username) {
  return `login:${username}`;
}

function createAttemptLimiter({
  db,
  secret,
  now = Date.now,
  accountLimit = ACCOUNT_ATTEMPTS,
  sourceLimit = SOURCE_ATTEMPTS,
}) {
  if (typeof secret !== "string") throw new TypeError("Falta el secreto estable de los límites de acceso.");
  const key = Buffer.from(secret, "base64");
  if (key.length < 32 || key.length > 64 || key.toString("base64") !== secret) {
    throw new TypeError("El secreto de límites debe tener de 32 a 64 bytes aleatorios en Base64 canónico.");
  }
  if (![accountLimit, sourceLimit].every((limit) => Number.isSafeInteger(limit) && limit > 0 && limit <= 10000)) {
    throw new TypeError("Los límites deben ser enteros positivos de hasta 10000 intentos.");
  }

  function time() {
    const value = now();
    if (!Number.isSafeInteger(value) || value <= 0 || !Number.isSafeInteger(value + ATTEMPT_WINDOW_MS)) {
      throw new Error("El reloj del servidor no es válido.");
    }
    return value;
  }

  function bucketKey(kind, value) {
    return createHmac("sha256", key)
      .update(JSON.stringify(["dmmarket:attempts:v1", kind, value]))
      .digest("hex");
  }

  async function load(connection, kind, identity) {
    const bucket = bucketKey(kind, identity);
    await connection.raw(
      "INSERT INTO dmmarket_auth_attempts (bucket_key, started_ms, hits, notified) VALUES (?, ?, 0, 0) ON DUPLICATE KEY UPDATE bucket_key = VALUES(bucket_key)",
      [bucket, time()],
    );
    const row = await connection("dmmarket_auth_attempts").where("bucket_key", bucket).forUpdate().first();
    const current = time();
    let started = Number(row.started_ms);
    let hits = Number(row.hits);
    let notified = Number(row.notified);
    if (
      !Number.isSafeInteger(started) ||
      started <= 0 ||
      !Number.isSafeInteger(started + ATTEMPT_WINDOW_MS) ||
      !Number.isSafeInteger(hits) ||
      hits < 0 ||
      ![0, 1].includes(notified)
    )
      throw new Error("El contador de acceso no es válido.");
    if (current >= started + ATTEMPT_WINDOW_MS) {
      started = current;
      hits = 0;
      notified = 0;
    }
    return { bucket, current, started, hits, notified };
  }

  async function store(connection, state, hits, notified = state.notified) {
    await connection("dmmarket_auth_attempts")
      .where("bucket_key", state.bucket)
      .update({ started_ms: state.started, hits, notified });
  }

  async function limited(connection, state, kind, targetId) {
    if (!state.notified) {
      await store(connection, state, state.hits, 1);
      await appendEvent(connection, {
        targetId,
        action: "auth.attempts_limited",
        outcome: "failure",
        reason: kind,
        occurredMs: state.current,
      });
    }
    return Math.max(1, Math.ceil((state.started + ATTEMPT_WINDOW_MS - state.current) / 1000));
  }

  function assertAccount(value) {
    if (typeof value !== "string" || value.length < 1 || value.length > 128) throw invalidSource();
  }

  function reject(retryAfterSeconds) {
    const error = new Error("Demasiados intentos de acceso. Vuelve a intentarlo más tarde.");
    error.status = 429;
    error.retryAfterSeconds = retryAfterSeconds;
    return error;
  }

  return Object.freeze({
    async check({ source, account: identity = null, targetUserId = null }) {
      const address = normalizeSource(source);
      if (identity !== null) assertAccount(identity);
      if (targetUserId !== null && (typeof targetUserId !== "string" || !/^[a-zA-Z0-9-]{1,36}$/.test(targetUserId)))
        throw invalidSource();
      const retryAfterSeconds = await db.transaction(async (connection) => {
        const bucket = await load(connection, "source", address);
        if (bucket.hits >= sourceLimit) return limited(connection, bucket, "source", null);
        await store(connection, bucket, bucket.hits + 1);
        if (identity === null) return 0;
        const state = await load(connection, "account", identity);
        return state.hits >= accountLimit ? limited(connection, state, "account", targetUserId) : 0;
      });
      if (retryAfterSeconds) throw reject(retryAfterSeconds);
    },
    async fail({ account: identity, connection = null }) {
      assertAccount(identity);
      const work = async (transaction) => {
        const state = await load(transaction, "account", identity);
        await store(transaction, state, state.hits + 1);
      };
      if (connection) return work(connection);
      await db.transaction(work);
    },
    async clear({ account: identity, connection = null }) {
      assertAccount(identity);
      const work = async (transaction) => {
        await transaction("dmmarket_auth_attempts").where("bucket_key", bucketKey("account", identity)).delete();
      };
      if (connection) return work(connection);
      await db.transaction(work);
    },
    async pruneExpired() {
      const [result] = await db.raw("DELETE FROM dmmarket_auth_attempts WHERE started_ms < ? LIMIT 1000", [
        time() - 2 * ATTEMPT_WINDOW_MS,
      ]);
      return Number(result.affectedRows);
    },
    async lockouts(ids, connection = db) {
      if (!Array.isArray(ids) || ids.length > 100 || ids.some((id) => !/^[a-zA-Z0-9-]{1,36}$/.test(id)))
        throw new TypeError("Los identificadores de cuenta no son válidos.");
      const buckets = new Map(ids.map((id) => [bucketKey("account", userAccount(id)), id]));
      if (!buckets.size) return new Map();
      const current = time();
      const rows = await connection("dmmarket_auth_attempts")
        .whereIn("bucket_key", [...buckets.keys()])
        .select("bucket_key", "started_ms", "hits");
      const locked = new Map();
      for (const row of rows) {
        const until = Number(row.started_ms) + ATTEMPT_WINDOW_MS;
        if (Number(row.hits) >= accountLimit && Number.isSafeInteger(until) && until > current)
          locked.set(buckets.get(row.bucket_key), until);
      }
      return locked;
    },
    async resetLockout(userId, connection = db) {
      if (typeof userId !== "string" || !/^[a-zA-Z0-9-]{1,36}$/.test(userId))
        throw new TypeError("El identificador de cuenta no es válido.");
      return Number(
        await connection("dmmarket_auth_attempts")
          .where("bucket_key", bucketKey("account", userAccount(userId)))
          .delete(),
      );
    },
  });
}

module.exports = {
  createAttemptLimiter,
  normalizeSource,
  requestSource,
  userAccount,
  loginAccount,
  ATTEMPT_WINDOW_MS,
  ACCOUNT_ATTEMPTS,
  SOURCE_ATTEMPTS,
};
