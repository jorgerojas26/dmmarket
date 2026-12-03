const { appendEvent } = require("../auth/identity");
const { FIELDS, normalizedIdentity, readIdentity, saveIdentity } = require("../identity");

function fail(status) {
  throw Object.assign(new Error("La operación de identidad no está permitida."), { status });
}

async function identity(connection, query) {
  if (Object.keys(query).length) fail(400);
  return readIdentity(connection);
}

async function updateIdentity(connection, user, body, query) {
  if (Object.keys(query).length) fail(400);
  const next = normalizedIdentity(body);
  await connection("dmmarket_identity").where("id", 1).forUpdate().first();
  const previous = await readIdentity(connection);
  if (FIELDS.every((key) => previous[key] === next[key])) return previous;
  await saveIdentity(connection, next);
  await appendEvent(connection, {
    actorId: user.id,
    action: "identity.updated",
    reason: JSON.stringify({ previous, next }),
    occurredMs: Date.now(),
  });
  return next;
}

module.exports = { identity, updateIdentity };
