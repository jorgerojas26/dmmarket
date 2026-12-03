const { createHash, randomBytes } = require("node:crypto");
const { assertAuthSchema, lockAccessMutation, accessFor, appendEvent, invalidateUser } = require("./identity");
const { hashPassword, verifyPassword } = require("./passwords");
const { normalizeSource, userAccount, loginAccount } = require("./attempts");
const { ABSOLUTE_SESSION_MS, IDLE_SESSION_MS, RECENT_AUTH_MS, MFA_ENROLLMENT_MS } = require("./http-security");

const MAX_CREDENTIAL_REQUESTS = 8;
const EXPIRED_CODES = {
  "idle-expiry": "SESSION_IDLE_EXPIRED",
  "absolute-expiry": "SESSION_ABSOLUTE_EXPIRED",
  "temporary-expiry": "TEMPORARY_CREDENTIAL_EXPIRED",
};
const REVOKED_CODES = {
  "credentials-reset": "SESSION_CREDENTIALS_RESET",
  "account-status": "SESSION_ACCOUNT_CHANGED",
};
let activeCredentialRequests = 0;

function sessionHash(sid) {
  if (typeof sid !== "string" || !/^[a-zA-Z0-9_-]{32,128}$/.test(sid)) return null;
  return createHash("sha256").update(sid).digest("hex");
}

function denied(status = 401, code) {
  return {
    error: {
      status,
      ...(code ? { code } : {}),
      message: status === 401 ? "La sesión o las credenciales no son válidas." : "Acceso no permitido.",
    },
  };
}

function deniedFailure(user, matches) {
  if (!user) return "unknown-account";
  if (!matches) return "password";
  if (Number(user.enabled) !== 1) return "account-disabled";
  return "credentials-changed";
}

function unwrap(result) {
  if (result.error) {
    const error = new Error(result.error.message);
    error.status = result.error.status;
    if (result.error.code) error.code = result.error.code;
    throw error;
  }
  return result.value;
}

async function createSessionService({ db, statusDb = db, mfa, attempts, now = Date.now }) {
  if (!mfa || typeof mfa.verifyToken !== "function") throw new TypeError("Se requiere el verificador MFA.");
  if (
    !attempts ||
    typeof attempts.check !== "function" ||
    typeof attempts.fail !== "function" ||
    typeof attempts.clear !== "function"
  )
    throw new TypeError("Se requieren límites persistentes de acceso.");
  await assertAuthSchema(db);
  const dummyHash = await hashPassword(randomBytes(32).toString("base64url"));

  function time() {
    const value = now();
    if (!Number.isSafeInteger(value) || value <= 0) throw new Error("El reloj del servidor no es válido.");
    return value;
  }

  async function event(connection, { actorId = null, targetId = null, action, outcome = "success", reason = null }) {
    await appendEvent(connection, { actorId, targetId, action, outcome, reason, occurredMs: time() });
  }

  function stageFor(user, state) {
    if (Number(user.must_change_password) === 1) return "password";
    if (Number(user.mfa_required) === 1 && !user.mfa_secret) return "mfa-enrollment";
    if (user.mfa_secret && state.mfa_ms === null) return "mfa";
    return "ready";
  }

  async function revoke(connection, state, reason, actorId = null) {
    const changed = await connection("dmmarket_auth_session_state")
      .where("sid_hash", state.sid_hash)
      .whereNull("revoked_ms")
      .update({
        revoked_ms: time(),
        revocation_reason: reason,
        pending_mfa_secret: null,
        pending_mfa_expires_ms: null,
      });
    if (changed) {
      await event(connection, { actorId, targetId: state.user_id, action: "auth.session_revoked", reason });
    }
  }

  async function lockSession(
    connection,
    hash,
    userId,
    { includeAccess = true, readOnly = false, shared = false } = {},
  ) {
    const userQuery = connection("dmmarket_auth_users").where("id", userId);
    const stateQuery = connection("dmmarket_auth_session_state").where("sid_hash", hash);
    const user = await (readOnly ? userQuery : shared ? userQuery.forShare() : userQuery.forUpdate()).first();
    const state = await (readOnly ? stateQuery : shared ? stateQuery.forShare() : stateQuery.forUpdate()).first();
    if (!user || !state || state.user_id !== user.id) return null;
    if (state.revoked_ms !== null) return { expired: REVOKED_CODES[state.revocation_reason] || "SESSION_REVOKED" };
    const current = time();
    const timestamps = [state.authenticated_ms, state.activity_ms, state.password_ms, state.mfa_ms]
      .filter((value) => value !== null)
      .map(Number);
    let reason;
    if (Number(user.enabled) !== 1 || Number(user.session_version) !== Number(state.session_version)) {
      reason = "account-changed";
    } else if (timestamps.some((value) => !Number.isSafeInteger(value) || value <= 0 || value > current)) {
      reason = "invalid-clock";
    } else if (current - Number(state.authenticated_ms) >= ABSOLUTE_SESSION_MS) {
      reason = "absolute-expiry";
    } else if (current - Number(state.activity_ms) >= IDLE_SESSION_MS) {
      reason = "idle-expiry";
    } else if (
      Number(user.must_change_password) === 1 &&
      user.temporary_expires_ms !== null &&
      current >= Number(user.temporary_expires_ms)
    ) {
      reason = "temporary-expiry";
    }
    if (reason) {
      if (!readOnly) await revoke(connection, state, reason);
      return { expired: EXPIRED_CODES[reason] };
    }
    if (!includeAccess) return { user, state };
    const access = await accessFor(connection, user.id);
    return { user, state, access, stage: stageFor(user, state) };
  }

  async function useSession(
    sid,
    work,
    { accessMutation = false, source = null, readOnly = false, shared = false, sessionDb = db } = {},
  ) {
    const hash = sessionHash(sid);
    const reference = hash
      ? await sessionDb("dmmarket_auth_session_state").where("sid_hash", hash).select("user_id").first()
      : null;
    const account = reference ? userAccount(reference.user_id) : null;
    if (source !== null)
      await attempts.check({
        source,
        account,
        targetUserId: reference?.user_id || null,
      });
    if (!reference) return unwrap(denied());
    const result = await sessionDb.transaction(async (connection) => {
      if (accessMutation) await lockAccessMutation(connection);
      const context = await lockSession(connection, hash, reference.user_id, { readOnly, shared });
      if (!context?.state) return denied(401, context?.expired);
      const result = await work(connection, context);
      if (!result.error) {
        const current = time();
        const state = context.state;
        const future = [state.authenticated_ms, state.activity_ms, state.password_ms, state.mfa_ms]
          .filter((value) => value !== null)
          .some((value) => Number(value) > current);
        if (
          future ||
          current - Number(state.authenticated_ms) >= ABSOLUTE_SESSION_MS ||
          current - Number(state.activity_ms) >= IDLE_SESSION_MS ||
          (Number(context.user.must_change_password) === 1 &&
            context.user.temporary_expires_ms !== null &&
            current >= Number(context.user.temporary_expires_ms))
        )
          return unwrap(denied());
      }
      if (source === null) return result;
      if (!result.error) await attempts.clear({ account, connection });
      else if (result.error.status === 401) await attempts.fail({ account, connection });
      return result;
    });
    return unwrap(result);
  }

  async function consumeMfa(connection, context, token) {
    const result = await mfa.verifyToken({
      userId: context.user.id,
      encryptedSecret: context.user.mfa_secret,
      token,
      lastUsedTimeStep: context.user.mfa_last_step === null ? null : Number(context.user.mfa_last_step),
    });
    if (!result.valid) return false;
    await connection("dmmarket_auth_users").where("id", context.user.id).update({ mfa_last_step: result.timeStep });
    await connection("dmmarket_auth_session_state")
      .where("sid_hash", context.state.sid_hash)
      .update({ mfa_ms: time() });
    context.state.mfa_ms = time();
    return true;
  }

  async function rotateSession(connection, context, newSid, reason, passwordMs, mfaMs) {
    const hash = sessionHash(newSid);
    if (!hash || hash === context.state.sid_hash) return unwrap(denied(400));
    const current = time();
    const version = await invalidateUser(connection, context.user.id, current, reason);
    const state = {
      sid_hash: hash,
      user_id: context.user.id,
      session_version: version,
      authenticated_ms: context.state.authenticated_ms,
      activity_ms: current,
      password_ms: passwordMs,
      mfa_ms: mfaMs,
      revoked_ms: null,
    };
    await connection("dmmarket_auth_session_state").insert(state);
    const user = await connection("dmmarket_auth_users").where("id", context.user.id).first();
    context.user = user;
    context.state = state;
    await event(connection, { actorId: user.id, targetId: user.id, action: reason });
    return { value: publicContext({ user, access: context.access, stage: stageFor(user, state) }) };
  }

  function publicContext(context) {
    return {
      user: { id: context.user.id, username: context.user.username, displayName: context.user.display_name },
      revision: Number(context.user.session_version),
      mfaEnabled: Boolean(context.user.mfa_secret),
      mfaRequired: Number(context.user.mfa_required) === 1,
      stage: context.stage,
      access: context.access,
    };
  }

  const service = {
    async login({ sid, username, password }, source) {
      const address = normalizeSource(source);
      const hash = sessionHash(sid);
      if (!hash) return unwrap(denied());
      const trimmed = typeof username === "string" ? username.trim() : "";
      const normalized = /^[a-zA-Z0-9._-]{1,64}$/.test(trimmed) ? trimmed.toLowerCase() : null;
      const before = normalized ? await db("dmmarket_auth_users").where("username", normalized).first() : null;
      const account = before ? userAccount(before.id) : loginAccount(normalized || "invalid");
      await attempts.check({ source: address, account, targetUserId: before?.id || null });
      const matches = await verifyPassword(password, before?.password_hash || dummyHash);
      const result = await db.transaction(async (connection) => {
        const user = before ? await connection("dmmarket_auth_users").where("id", before.id).forUpdate().first() : null;
        const current = time();
        const valid =
          Boolean(matches) &&
          Boolean(user) &&
          Number(user.enabled) === 1 &&
          user.password_hash === before.password_hash &&
          user.session_version === before.session_version;
        if (!valid) {
          await event(connection, {
            targetId: user?.id || null,
            action: "auth.login_failed",
            outcome: "failure",
            reason: normalized === null ? "username-invalid" : deniedFailure(user, matches),
          });
          return denied();
        }
        if (
          Number(user.must_change_password) === 1 &&
          user.temporary_expires_ms !== null &&
          current >= Number(user.temporary_expires_ms)
        ) {
          await event(connection, {
            targetId: user.id,
            action: "auth.login_failed",
            outcome: "failure",
            reason: "temporary-credential",
          });
          return denied(401, "TEMPORARY_CREDENTIAL_EXPIRED");
        }
        const state = {
          sid_hash: hash,
          user_id: user.id,
          session_version: user.session_version,
          authenticated_ms: current,
          activity_ms: current,
          password_ms: current,
          mfa_ms: null,
          revoked_ms: null,
        };
        await connection("dmmarket_auth_session_state").insert(state);
        const access = await accessFor(connection, user.id);
        const stage = stageFor(user, state);
        await event(connection, {
          actorId: user.id,
          targetId: user.id,
          action: "auth.login_succeeded",
          reason: stage,
        });
        return { value: publicContext({ user, access, stage }) };
      });
      if (result.error && !result.error.code) await attempts.fail({ account });
      if (!result.error) await attempts.clear({ account });
      return unwrap(result);
    },
    async status(sid) {
      return useSession(sid, async (_connection, context) => ({ value: publicContext(context) }), {
        readOnly: true,
        sessionDb: statusDb,
      });
    },
    async withSession(
      sid,
      { activity = false, recent = false, accessMutation = false, readOnly = false } = {},
      work = async ({ user, stage, access }) => ({ user, stage, access }),
    ) {
      if (readOnly && (activity || recent || accessMutation))
        throw new TypeError("Las operaciones protegidas requieren bloquear la sesión.");
      const recentWindow = recent === true ? RECENT_AUTH_MS : Number(recent);
      const value = await useSession(
        sid,
        async (connection, context) => {
          if (context.stage !== "ready") return denied(403);
          const current = time();
          if (
            recent &&
            (current - Number(context.state.password_ms) >= recentWindow ||
              (context.user.mfa_secret &&
                (context.state.mfa_ms === null || current - Number(context.state.mfa_ms) >= recentWindow)))
          )
            return denied(403, "RECENT_AUTH_REQUIRED");
          if (activity) {
            await connection("dmmarket_auth_session_state")
              .where("sid_hash", context.state.sid_hash)
              .update({ activity_ms: current });
          }
          if (activity) context.state.activity_ms = current;
          const value = await work({ ...publicContext(context), transaction: connection });
          if (
            recent &&
            (time() - Number(context.state.password_ms) >= recentWindow ||
              (context.user.mfa_secret &&
                (context.state.mfa_ms === null || time() - Number(context.state.mfa_ms) >= recentWindow)))
          )
            return unwrap(denied(403, "RECENT_AUTH_REQUIRED"));
          return { value };
        },
        { accessMutation, readOnly, shared: !activity && !accessMutation },
      );
      if (readOnly) await service.status(sid);
      return value;
    },
    async changePassword(sid, { currentPassword, newPassword, token, newSid } = {}, source) {
      if (!sessionHash(newSid) || newSid === sid) return unwrap(denied(400));
      return useSession(
        sid,
        async (connection, context) => {
          if (!["password", "ready"].includes(context.stage)) return denied(403);
          if (!(await verifyPassword(currentPassword, context.user.password_hash))) {
            await event(connection, {
              targetId: context.user.id,
              action: "auth.password_change_failed",
              outcome: "failure",
            });
            return denied();
          }
          if (await verifyPassword(newPassword, context.user.password_hash)) return denied(400);
          if (context.stage === "ready" && context.user.mfa_secret && !(await consumeMfa(connection, context, token))) {
            await event(connection, {
              targetId: context.user.id,
              action: "auth.password_change_failed",
              outcome: "failure",
            });
            return denied();
          }
          const encoded = await hashPassword(newPassword);
          await connection("dmmarket_auth_users").where("id", context.user.id).update({
            password_hash: encoded,
            must_change_password: false,
            temporary_expires_ms: null,
          });
          return rotateSession(
            connection,
            context,
            newSid,
            "auth.password_changed",
            time(),
            context.stage === "ready" && context.user.mfa_secret ? time() : null,
          );
        },
        { accessMutation: true, source: normalizeSource(source) },
      );
    },
    async beginMfaEnrollment(sid, password, source) {
      return useSession(
        sid,
        async (connection, context) => {
          if (!["mfa-enrollment", "ready"].includes(context.stage) || context.user.mfa_secret) return denied(403);
          if (!(await verifyPassword(password, context.user.password_hash))) {
            await event(connection, {
              targetId: context.user.id,
              action: "auth.enrollment_failed",
              outcome: "failure",
            });
            return denied();
          }
          const enrollment = await mfa.createEnrollment(context.user.id, context.user.username);
          const current = time();
          await connection("dmmarket_auth_session_state")
            .where("sid_hash", context.state.sid_hash)
            .update({
              pending_mfa_secret: enrollment.encryptedSecret,
              pending_mfa_expires_ms: current + MFA_ENROLLMENT_MS,
              password_ms: current,
              activity_ms: current,
            });
          await event(connection, {
            actorId: context.user.id,
            targetId: context.user.id,
            action: "auth.enrollment_started",
          });
          context.state.activity_ms = current;
          context.state.password_ms = current;
          return { value: { uri: enrollment.uri, expiresAtMs: current + MFA_ENROLLMENT_MS } };
        },
        { accessMutation: true, source: normalizeSource(source) },
      );
    },
    async finishMfaEnrollment(sid, { token, newSid } = {}, source) {
      if (!sessionHash(newSid) || newSid === sid) return unwrap(denied(400));
      return useSession(
        sid,
        async (connection, context) => {
          const current = time();
          if (
            !["mfa-enrollment", "ready"].includes(context.stage) ||
            context.user.mfa_secret ||
            !context.state.pending_mfa_secret
          )
            return denied(403);
          if (
            !Number.isSafeInteger(Number(context.state.pending_mfa_expires_ms)) ||
            Number(context.state.pending_mfa_expires_ms) <= current
          )
            return denied(403, "MFA_ENROLLMENT_EXPIRED");
          const checked = await mfa.verifyToken({
            userId: context.user.id,
            encryptedSecret: context.state.pending_mfa_secret,
            token,
            lastUsedTimeStep: null,
          });
          if (!checked.valid) {
            await event(connection, {
              targetId: context.user.id,
              action: "auth.enrollment_failed",
              outcome: "failure",
            });
            return denied();
          }
          await connection("dmmarket_auth_users").where("id", context.user.id).update({
            mfa_secret: context.state.pending_mfa_secret,
            mfa_last_step: checked.timeStep,
          });
          return rotateSession(connection, context, newSid, "auth.mfa_enrolled", context.state.password_ms, current);
        },
        { accessMutation: true, source: normalizeSource(source) },
      );
    },
    async disableMfa(sid, { password, token, newSid } = {}, source) {
      if (!sessionHash(newSid) || newSid === sid) return unwrap(denied(400));
      return useSession(
        sid,
        async (connection, context) => {
          if (context.stage !== "ready" || Number(context.user.mfa_required) === 1 || !context.user.mfa_secret)
            return denied(403);
          if (
            !(await verifyPassword(password, context.user.password_hash)) ||
            !(await consumeMfa(connection, context, token))
          ) {
            await event(connection, {
              targetId: context.user.id,
              action: "auth.mfa_disable_failed",
              outcome: "failure",
            });
            return denied();
          }
          await connection("dmmarket_auth_users")
            .where("id", context.user.id)
            .update({ mfa_secret: null, mfa_last_step: null });
          return rotateSession(connection, context, newSid, "auth.mfa_disabled", time(), null);
        },
        { accessMutation: true, source: normalizeSource(source) },
      );
    },
    async verifyMfa(sid, token, source) {
      return useSession(
        sid,
        async (connection, context) => {
          if (!["mfa", "ready"].includes(context.stage) || !context.user.mfa_secret) return denied(403);
          if (!(await consumeMfa(connection, context, token))) {
            await event(connection, { targetId: context.user.id, action: "auth.mfa_failed", outcome: "failure" });
            return denied();
          }
          const current = time();
          await connection("dmmarket_auth_session_state")
            .where("sid_hash", context.state.sid_hash)
            .update({ mfa_ms: current, activity_ms: current });
          await event(connection, { actorId: context.user.id, targetId: context.user.id, action: "auth.mfa_verified" });
          context.state.activity_ms = current;
          context.state.mfa_ms = current;
          return { value: { stage: "ready" } };
        },
        { source: normalizeSource(source) },
      );
    },
    async reauthenticate(sid, { password, token }, source) {
      return useSession(
        sid,
        async (connection, context) => {
          if (context.stage !== "ready") return denied(403);
          const passwordValid = await verifyPassword(password, context.user.password_hash);
          const mfaRequired = Boolean(context.user.mfa_secret);
          if (!passwordValid || (mfaRequired && !(await consumeMfa(connection, context, token)))) {
            await event(connection, {
              targetId: context.user.id,
              action: "auth.reauthentication_failed",
              outcome: "failure",
            });
            return denied();
          }
          const current = time();
          await connection("dmmarket_auth_session_state")
            .where("sid_hash", context.state.sid_hash)
            .update({ password_ms: current, activity_ms: current });
          await event(connection, {
            actorId: context.user.id,
            targetId: context.user.id,
            action: "auth.reauthenticated",
          });
          context.state.activity_ms = current;
          context.state.password_ms = current;
          return { value: { stage: "ready" } };
        },
        { source: normalizeSource(source) },
      );
    },
    async logout(sid) {
      const hash = sessionHash(sid);
      if (!hash) return;
      const reference = await db("dmmarket_auth_session_state").where("sid_hash", hash).select("user_id").first();
      if (!reference) return;
      await db.transaction(async (connection) => {
        const context = await lockSession(connection, hash, reference.user_id, { includeAccess: false });
        if (context?.state) await revoke(connection, context.state, "logout", context.user.id);
      });
    },
  };
  for (const name of [
    "login",
    "changePassword",
    "beginMfaEnrollment",
    "finishMfaEnrollment",
    "verifyMfa",
    "disableMfa",
    "reauthenticate",
  ]) {
    const work = service[name];
    service[name] = async (...args) => {
      if (activeCredentialRequests >= MAX_CREDENTIAL_REQUESTS) {
        const error = new Error("El servicio de acceso está ocupado. Vuelve a intentarlo.");
        error.status = 503;
        error.retryAfterSeconds = 1;
        throw error;
      }
      activeCredentialRequests += 1;
      try {
        return await work(...args);
      } finally {
        activeCredentialRequests -= 1;
      }
    };
  }
  return Object.freeze(service);
}

module.exports = { createSessionService, MAX_CREDENTIAL_REQUESTS };
