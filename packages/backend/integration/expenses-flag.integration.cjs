const { startEnvironment } = require("../../../tests/support/auth-environment.cjs");

let environment;
const grants = (...capabilities) => capabilities.map((capability) => ({ capability, scope: "global" }));

async function client(permissions) {
  const user = await environment.seedUser({ permissions });
  const connection = environment.client();
  expect((await connection.login(user)).body.stage).toBe("ready");
  return connection;
}

beforeAll(async () => {
  environment = await startEnvironment({ web: true });
});

afterAll(async () => environment?.close());

test("el módulo de gastos no se expone mientras el flag está apagado", async () => {
  expect((await environment.client().request("/api/features")).status).toBe(401);
  const reader = await client(grants("expenses.list.read"));
  expect((await reader.request("/api/features")).body).toEqual({ expenses: false });
  const hidden = await reader.request("/api/expenses");
  expect(hidden.status).toBe(404);
  expect(hidden.body.error.code).toBe("EXPENSES_DISABLED");
  expect((await reader.request("/api/expenses/summary?from=2026-01-01&to=2026-01-31")).status).toBe(404);
  expect((await reader.request("/api/expenses/categories")).status).toBe(404);
});
