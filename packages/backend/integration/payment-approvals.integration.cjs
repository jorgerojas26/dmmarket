const { randomUUID } = require("node:crypto");
const { startEnvironment } = require("../../../tests/support/auth-environment.cjs");
const { seedSales } = require("../../../tests/support/sales-fixtures.cjs");
const { seedReceivables, prepareReceivablesWrites } = require("../../../tests/support/receivables-fixtures.cjs");

let environment;
let cashier;
let reviewer;

const grant = (capability) => ({ capability, scope: "global" });
const payment = (amount = "60", extra = {}) => ({
  type: "payment",
  amount,
  currency: "USD",
  date: "2026-01-10",
  method: "EFECTIVO",
  ...extra,
});
const review = (permissions) => environment.seedUser({ permissions, enrolled: true });

async function login(user) {
  const client = environment.client();
  await client.login(user);
  const mfa = await client.request("/api/auth/mfa", {
    method: "POST",
    body: { token: await environment.token(user.secret) },
  });
  expect(mfa.status).toBe(200);
  return { user, client };
}

async function register(who, body = payment(), clientId = "C") {
  return who.client.request(`/api/receivables/${clientId}/payments`, {
    method: "POST",
    body: { ...body, requestId: randomUUID() },
  });
}

beforeAll(async () => {
  environment = await startEnvironment({ web: true });
  await seedSales(environment.db);
  await seedReceivables(environment.db);
  await prepareReceivablesWrites(environment.db);
  cashier = await login(
    await review([grant("receivables.read"), grant("receivables.payment"), grant("receivables.void")]),
  );
  reviewer = await login(await review([grant("receivables.read"), grant("receivables.review")]));
});

afterAll(async () => {
  await environment?.close();
});

beforeEach(async () => {
  for (const table of [
    "dmmarket_payment_submissions",
    "cxc_cierres",
    "cxc_cruces",
    "cxc_operaciones",
    "cxc_movimientos",
    "dmmarket_receivables_locks",
  ])
    await environment.db(table).del();
  await environment
    .db("cxc_documentos")
    .update({ SaldoActual: environment.db.raw("MontoOriginal"), Estatus: "PENDIENTE" });
});

test("el cajero registra el abono sin afectar la deuda ni poder aprobarlo", async () => {
  const registered = await register(cashier);
  expect(registered.status).toBe(200);
  expect(registered.body.submission).toMatchObject({
    state: "PENDING",
    amount: "60.0000",
    currency: "USD",
  });
  expect(await environment.db("cxc_movimientos")).toHaveLength(0);
  expect(await environment.db("cxc_cruces")).toHaveLength(0);
  const account = await cashier.client.request("/api/receivables/C");
  expect(account.body.pendingReview).toBe("60.0000");
  expect(account.body.summary.balance).toBe("300.0000");

  const detail = await cashier.client.request(`/api/receivables/payments/${registered.body.submission.id}`);
  expect(detail.status).toBe(200);
  expect(detail.body.proposal.applications.map((row) => [row.id, row.amount])).toEqual([[1, "60.0000"]]);
  const denied = await cashier.client.request(`/api/receivables/payments/${registered.body.submission.id}/approve`, {
    method: "POST",
    body: { snapshot: detail.body.proposal.snapshot },
  });
  expect(denied.status).toBe(403);
  expect(await environment.db("cxc_movimientos")).toHaveLength(0);
});

test("el responsable de conciliación aprueba con su propia atribución y auditoría", async () => {
  const registered = await register(cashier);
  const id = registered.body.submission.id;
  const pending = await reviewer.client.request("/api/receivables/payments?period=today&state=pending");
  expect(pending.status).toBe(200);
  expect(pending.body.data.map((row) => row.id)).toEqual([id]);
  expect(pending.body.summary.pending).toBe(1);
  expect(pending.body.summary.pendingBase).toBe("60.0000");

  const detail = await reviewer.client.request(`/api/receivables/payments/${id}`);
  expect(detail.body.submission.corrects).toBeNull();
  const approved = await reviewer.client.request(`/api/receivables/payments/${id}/approve`, {
    method: "POST",
    body: { snapshot: detail.body.proposal.snapshot },
  });
  expect(approved.status).toBe(200);
  expect(approved.body.submission.state).toBe("APPROVED");
  expect(approved.body.submission.movementId).toBeGreaterThan(0);

  const movement = await environment.db("cxc_movimientos").first();
  expect(movement.MontoBase).toBe("60.0000");
  const operation = await environment.db("cxc_operaciones").where("Tipo", "ABONO").first();
  expect(operation.ActorId).toBe(reviewer.user.id);
  expect(await environment.db("dmmarket_auth_events").where("action", "receivables.approved").first()).toMatchObject({
    actor_id: reviewer.user.id,
  });
  const account = await reviewer.client.request("/api/receivables/C");
  expect(account.body.summary.balance).toBe("240.0000");
  expect(account.body.pendingReview).toBe("0.0000");

  expect(await environment.db("cxc_movimientos")).toHaveLength(1);
  const replay = await reviewer.client.request(`/api/receivables/payments/${id}/approve`, {
    method: "POST",
    body: { snapshot: detail.body.proposal.snapshot },
  });
  expect(replay.status).toBe(200);
  expect(await environment.db("cxc_movimientos")).toHaveLength(1);
});

test("el rechazo conserva el abono y una corrección vinculada requiere otra aprobación", async () => {
  const original = await register(cashier, payment("40", { reference: "111111" }));
  const rejected = await reviewer.client.request(`/api/receivables/payments/${original.body.submission.id}/reject`, {
    method: "POST",
    body: { reason: "Referencia incorrecta" },
  });
  expect(rejected.status).toBe(200);
  expect(rejected.body.submission).toMatchObject({
    state: "REJECTED",
    rejectionReason: "Referencia incorrecta",
  });
  expect(await environment.db("cxc_movimientos")).toHaveLength(0);
  expect(await environment.db("dmmarket_auth_events").where("action", "receivables.rejected").first()).toMatchObject({
    actor_id: reviewer.user.id,
  });

  const correction = await register(
    cashier,
    payment("40", { reference: "222222", correctsId: original.body.submission.id }),
  );
  expect(correction.status).toBe(200);
  expect(correction.body.submission.corrects).toMatchObject({ id: original.body.submission.id });
  const repeated = await register(
    cashier,
    payment("40", { reference: "333333", correctsId: original.body.submission.id }),
  );
  expect(repeated.status).toBe(409);

  const detail = await reviewer.client.request(`/api/receivables/payments/${correction.body.submission.id}`);
  const approved = await reviewer.client.request(`/api/receivables/payments/${correction.body.submission.id}/approve`, {
    method: "POST",
    body: { snapshot: detail.body.proposal.snapshot },
  });
  expect(approved.status).toBe(200);
  const stored = await reviewer.client.request(`/api/receivables/payments/${original.body.submission.id}`);
  expect(stored.body.submission).toMatchObject({
    state: "REJECTED",
    rejectionReason: "Referencia incorrecta",
    correctedBy: { id: correction.body.submission.id },
  });
  expect((await environment.db("cxc_movimientos").first()).Referencia).toBe("222222");
});

test("sin permiso de revisión no se aprueba ni se rechaza, y el registro directo está bloqueado", async () => {
  const registered = await register(cashier);
  const id = registered.body.submission.id;
  const detail = await reviewer.client.request(`/api/receivables/payments/${id}`);
  expect(
    (
      await cashier.client.request(`/api/receivables/payments/${id}/reject`, {
        method: "POST",
        body: { reason: "No corresponde" },
      })
    ).status,
  ).toBe(403);

  const direct = await cashier.client.request("/api/receivables/C/operations", {
    method: "POST",
    body: { ...payment(), requestId: randomUUID(), snapshot: detail.body.proposal.snapshot },
  });
  expect(direct.status).toBe(400);
  expect(await environment.db("cxc_movimientos")).toHaveLength(0);

  const outsider = await login(await review([grant("sales.dashboard.read"), grant("sales.dashboard.amounts")]));
  expect((await outsider.client.request("/api/receivables/payments")).status).toBe(403);
  expect(
    (
      await outsider.client.request(`/api/receivables/payments/${id}/approve`, {
        method: "POST",
        body: { snapshot: detail.body.proposal.snapshot },
      })
    ).status,
  ).toBe(403);
});
