const { randomUUID } = require("node:crypto");
const { startEnvironment } = require("../../../tests/support/auth-environment.cjs");
const { ACCOUNT_ATTEMPTS } = require("../auth/attempts");
let environment;
beforeAll(async () => {
  environment = await startEnvironment({ web: true });
});
afterAll(async () => environment?.close());

async function signIn(permissions) {
  const user = await environment.seedUser({ permissions });
  const client = environment.client();
  expect((await client.login(user)).body.stage).toBe("ready");
  return { user, client };
}

async function lock(user) {
  const client = environment.client();
  for (let index = 0; index < ACCOUNT_ATTEMPTS; index++)
    expect((await client.login({ ...user, password: "contraseña incorrecta" })).status).toBe(401);
  expect((await client.login(user)).status).toBe(429);
}

const recovery = [{ capability: "access.recovery.read" }, { capability: "access.recovery.unlock" }];

test("el desbloqueo devuelve el acceso de inmediato y queda auditado", async () => {
  const { user: owner, client } = await signIn(recovery);
  const target = await environment.seedUser({ permissions: [] });
  await lock(target);
  const detail = await client.request(`/api/auth/users/${target.id}`);
  expect(detail.status).toBe(200);
  expect(detail.body.locked_until_ms).toBeGreaterThan(Date.now());
  const directory = await client.request(`/api/auth/directory?search=${target.username}&state=all`);
  expect(directory.body.data.find((user) => user.id === target.id).locked_until_ms).toBe(detail.body.locked_until_ms);
  const reset = await client.request(`/api/auth/users/${target.id}/lockout/reset`, { method: "POST", body: {} });
  expect(reset.status).toBe(200);
  expect(reset.body).toEqual({ id: target.id, unlocked: 1 });
  expect((await client.request(`/api/auth/users/${target.id}`)).body.locked_until_ms).toBeNull();
  expect((await environment.client().login(target)).body.stage).toBe("ready");
  const events = await environment
    .db("dmmarket_auth_events")
    .where({ target_user_id: target.id, action: "auth.user_lockout_reset" });
  expect(events).toHaveLength(1);
  expect(events[0].actor_id).toBe(owner.id);
});

test("sin el permiso dedicado el bloqueo se conserva", async () => {
  const { client } = await signIn([{ capability: "access.recovery.read" }, { capability: "access.recovery.execute" }]);
  const target = await environment.seedUser({ permissions: [] });
  await lock(target);
  expect(
    (await client.request(`/api/auth/users/${target.id}/lockout/reset`, { method: "POST", body: {} })).status,
  ).toBe(403);
  expect((await client.request(`/api/auth/users/${target.id}`)).body.locked_until_ms).toBeGreaterThan(Date.now());
  expect((await environment.client().login(target)).status).toBe(429);
});

test("una cuenta sin bloqueo activo no genera auditoría", async () => {
  const { client } = await signIn(recovery);
  const target = await environment.seedUser({ permissions: [] });
  const reset = await client.request(`/api/auth/users/${target.id}/lockout/reset`, { method: "POST", body: {} });
  expect(reset.status).toBe(200);
  expect(reset.body).toEqual({ id: target.id, unlocked: 0 });
  expect(
    await environment
      .db("dmmarket_auth_events")
      .where({ target_user_id: target.id, action: "auth.user_lockout_reset" }),
  ).toHaveLength(0);
  expect((await client.request(`/api/auth/users/${target.id}`)).body.locked_until_ms).toBeNull();
  expect(
    (await client.request(`/api/auth/users/${randomUUID()}/lockout/reset`, { method: "POST", body: {} })).status,
  ).toBe(404);
  expect(
    (await client.request("/api/auth/users/cuenta.invalida/lockout/reset", { method: "POST", body: {} })).status,
  ).toBe(400);
});
