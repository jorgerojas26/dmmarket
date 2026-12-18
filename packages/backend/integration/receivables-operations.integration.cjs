const { randomUUID } = require("node:crypto");
const { startEnvironment } = require("../../../tests/support/auth-environment.cjs");
const { seedSales } = require("../../../tests/support/sales-fixtures.cjs");
const { seedReceivables, prepareReceivablesWrites } = require("../../../tests/support/receivables-fixtures.cjs");
let environment;
let operator;
let approver;
const grant = (capability) => ({ capability, scope: "global" });
const payment = (amount = "150") => ({
  type: "payment",
  amount,
  currency: "USD",
  date: "2026-01-10",
  method: "EFECTIVO",
});
const transfer = (reference, amount = "150") => ({
  ...payment(amount),
  method: "TRANSFERENCIA",
  bank: "Banco sintético",
  reference,
});
async function actor(permissions) {
  const user = await environment.seedUser({ permissions, enrolled: true });
  const client = environment.client();
  await client.login(user);
  expect(
    (await client.request("/api/auth/mfa", { method: "POST", body: { token: await environment.token(user.secret) } }))
      .status,
  ).toBe(200);
  return { user, client };
}
async function preview(who, payload, id = "C") {
  const result = await who.client.request(`/api/receivables/${id}/preview`, { method: "POST", body: payload });
  expect(result.status).toBe(200);
  return result.body;
}
async function register(who, payload, id = "C", requestId = randomUUID()) {
  const response = await who.client.request(`/api/receivables/${id}/payments`, {
    method: "POST",
    body: { ...payload, requestId },
  });
  return { response, requestId };
}
async function approveLatest(who, requestId, submissionId) {
  const detail = await who.client.request(`/api/receivables/payments/${submissionId}`);
  expect(detail.status).toBe(200);
  return who.client.request(`/api/receivables/payments/${submissionId}/approve`, {
    method: "POST",
    body: { snapshot: detail.body.proposal.snapshot },
  });
}
async function run(who, payload, id = "C") {
  if (payload.type !== "payment") {
    const plan = await preview(who, payload, id);
    const body = { ...payload, requestId: randomUUID(), snapshot: plan.snapshot };
    return {
      response: await who.client.request(`/api/receivables/${id}/operations`, { method: "POST", body }),
      plan,
      body,
    };
  }
  const registered = await register(who, payload, id);
  if (registered.response.status !== 200) return { response: registered.response };
  const submissionId = registered.response.body.submission.id;
  const response = await approveLatest(approver, registered.requestId, submissionId);
  return { response, requestId: registered.requestId, submissionId };
}
beforeAll(async () => {
  environment = await startEnvironment({ web: true });
  await seedSales(environment.db);
  await seedReceivables(environment.db);
  await prepareReceivablesWrites(environment.db);
  operator = await actor([
    grant("receivables.read"),
    grant("receivables.payment"),
    grant("receivables.void"),
    grant("receivables.close"),
    grant("receivables.reopen"),
  ]);
  approver = await actor([grant("receivables.read"), grant("receivables.review")]);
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

test("esquema validado y aprobación comparten transacción, usuario real e histórico entre vendedores", async () => {
  const status = await operator.client.request("/api/receivables/status");
  expect(status.body.writesAvailable).toBe(true);
  const { response, requestId, submissionId } = await run(operator, payment());
  expect(response.status).toBe(200);
  expect(response.body.submission).toMatchObject({ id: submissionId, state: "APPROVED" });
  expect(response.body.result).toMatchObject({
    actorId: approver.user.id,
    applied: "150.0000",
    excess: "0.0000",
    balanceAfter: "150.0000",
  });
  expect(response.body.result.applications.map((row) => [row.id, row.amount])).toEqual([
    [1, "100.0000"],
    [2, "50.0000"],
  ]);
  const submission = await environment.db("dmmarket_payment_submissions").where("OperacionId", submissionId).first();
  expect(submission).toMatchObject({
    Estado: "APPROVED",
    RegistradoPor: operator.user.id,
    DecididoPor: approver.user.id,
  });
  const row = await environment.db("cxc_operaciones").where("IdOperacion", submissionId).first();
  expect(row.ActorId).toBe(approver.user.id);
  expect((typeof row.Datos === "string" ? JSON.parse(row.Datos) : row.Datos).actorId).toBe(approver.user.id);
  expect(
    await environment
      .db("dmmarket_auth_events")
      .where({ actor_id: operator.user.id, action: "receivables.payment_registered", reason: submissionId })
      .first(),
  ).toBeTruthy();
  expect(
    await environment
      .db("dmmarket_auth_events")
      .where({ actor_id: approver.user.id, action: "receivables.approved", reason: submissionId })
      .first(),
  ).toBeTruthy();
});

test("repetición idempotente no crea un segundo cobro y los permisos se verifican antes del replay", async () => {
  const first = await register(operator, payment("50"));
  expect(first.response.status).toBe(200);
  const again = await register(operator, payment("50"), "C", first.requestId);
  expect(again.response.status).toBe(200);
  expect(again.response.body.submission.id).toBe(first.response.body.submission.id);
  const approved = await approveLatest(approver, first.requestId, first.response.body.submission.id);
  expect(approved.status).toBe(200);
  const replay = await approveLatest(approver, first.requestId, first.response.body.submission.id);
  expect(replay.status).toBe(200);
  expect(replay.body.result).toEqual(approved.body.result);
  expect(Number((await environment.db("cxc_movimientos").count("* as n").first()).n)).toBe(1);

  const readOnly = await actor([grant("receivables.read")]);
  expect((await register(readOnly, payment("50"))).response.status).toBe(403);
  expect(
    (
      await readOnly.client.request(`/api/receivables/payments/${first.response.body.submission.id}/approve`, {
        method: "POST",
        body: { snapshot: "0".repeat(64) },
      })
    ).status,
  ).toBe(403);
  const paymentOnly = await actor([grant("receivables.read"), grant("receivables.payment")]);
  expect(
    (
      await paymentOnly.client.request(`/api/receivables/payments/${first.response.body.submission.id}/reject`, {
        method: "POST",
        body: { reason: "Sin permiso de revisión" },
      })
    ).status,
  ).toBe(403);
  const reused = await register(operator, payment("51"), "C", first.requestId);
  expect(reused.response.status).toBe(409);
});

test("actor enviado por cliente y CSRF incorrecto no alteran el saldo", async () => {
  const payload = payment("10");
  expect(
    (
      await operator.client.request("/api/receivables/C/preview", {
        method: "POST",
        body: { ...payload, actorId: randomUUID() },
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await operator.client.request("/api/receivables/C/payments", {
        method: "POST",
        body: { ...payload, requestId: randomUUID() },
        csrf: "invalid",
      })
    ).status,
  ).toBe(403);
  expect(
    (await operator.client.request("/api/receivables/C/operations", { method: "POST", body: payload })).status,
  ).toBe(400);
  expect((await environment.db("cxc_documentos").where("IdDocumento", 1).first()).SaldoActual).toBe("100.0000");
  expect(await environment.db("cxc_movimientos")).toHaveLength(0);
});

test("cierres, reapertura y anulación conservan saldo y requieren permisos separados", async () => {
  const paid = await run(operator, payment("30"));
  expect(paid.response.status).toBe(200);
  const closed = await run(operator, { type: "close", id: 1, reason: "Cierre sintético conciliado" });
  expect(closed.response.status).toBe(200);
  expect((await environment.db("cxc_documentos").where("IdDocumento", 1).first()).SaldoActual).toBe("0.0000");
  const reopened = await run(operator, { type: "reopen", id: 1, reason: "Reabrir cierre de prueba" });
  expect(reopened.response.status).toBe(200);
  expect((await environment.db("cxc_documentos").where("IdDocumento", 1).first()).SaldoActual).toBe("70.0000");
  const reversed = await run(operator, {
    type: "void",
    id: paid.response.body.result.movementId,
    reason: "Anular abono sintético",
  });
  expect(reversed.response.status).toBe(200);
  expect((await environment.db("cxc_documentos").where("IdDocumento", 1).first()).SaldoActual).toBe("100.0000");
  const paymentOnly = await actor([grant("receivables.read"), grant("receivables.payment")]);
  for (const type of ["close", "reopen", "void"])
    expect(
      (
        await paymentOnly.client.request("/api/receivables/C/preview", {
          method: "POST",
          body: { type, id: 1, reason: "Sin autorización" },
        })
      ).status,
    ).toBe(403);
});

test("aprobar dos veces la misma previsualización no aplica el abono dos veces", async () => {
  const registered = await register(operator, payment("150"));
  const detail = await approver.client.request(`/api/receivables/payments/${registered.response.body.submission.id}`);
  const results = await Promise.all(
    [1, 2].map(() =>
      approver.client.request(`/api/receivables/payments/${registered.response.body.submission.id}/approve`, {
        method: "POST",
        body: { snapshot: detail.body.proposal.snapshot },
      }),
    ),
  );
  expect(results.map((result) => result.status).sort()).toEqual([200, 200]);
  expect(results[1].body.result).toEqual(results[0].body.result);
  expect(Number((await environment.db("cxc_movimientos").count("* as n").first()).n)).toBe(1);
});

test("fallo de auditoría revierte abono, cruces, operación y saldos", async () => {
  const registered = await register(operator, payment("25"));
  const detail = await approver.client.request(`/api/receivables/payments/${registered.response.body.submission.id}`);
  await environment.db.schema.renameTable("dmmarket_auth_events", "held_auth_events");
  try {
    const result = await approver.client.request(
      `/api/receivables/payments/${registered.response.body.submission.id}/approve`,
      { method: "POST", body: { snapshot: detail.body.proposal.snapshot } },
    );
    expect(result.status).toBe(503);
    for (const table of ["cxc_movimientos", "cxc_cruces", "cxc_operaciones"])
      expect(Number((await environment.db(table).count("* as n").first()).n)).toBe(0);
    expect((await environment.db("cxc_documentos").where("IdDocumento", 1).first()).SaldoActual).toBe("100.0000");
    expect(
      (
        await environment
          .db("dmmarket_payment_submissions")
          .where("OperacionId", registered.response.body.submission.id)
          .first()
      ).Estado,
    ).toBe("PENDING");
  } finally {
    await environment.db.schema.renameTable("held_auth_events", "dmmarket_auth_events");
  }
  expect((await approveLatest(approver, registered.requestId, registered.response.body.submission.id)).status).toBe(
    200,
  );
  expect(Number((await environment.db("cxc_movimientos").count("* as n").first()).n)).toBe(1);
});

test("sin motor transaccional no hay previsualización operativa ni escritura y no se convierte automáticamente", async () => {
  await environment.db.raw("ALTER TABLE cxc_cruces ENGINE=MyISAM");
  try {
    const status = await operator.client.request("/api/receivables/status");
    expect(status.body.writesAvailable).toBe(false);
    expect(
      (await operator.client.request("/api/receivables/C/preview", { method: "POST", body: payment("5") })).status,
    ).toBe(503);
    expect((await register(operator, payment("5"))).response.status).toBe(503);
    expect(Number((await environment.db("cxc_movimientos").count("* as n").first()).n)).toBe(0);
    expect(await environment.db("dmmarket_payment_submissions")).toHaveLength(0);
  } finally {
    await environment.db.raw("ALTER TABLE cxc_cruces ENGINE=InnoDB");
  }
});

test("registrar el abono pendiente no exige reautenticación y la reversión no elimina la atribución", async () => {
  const who = await actor([grant("receivables.read"), grant("receivables.payment")]);
  await environment
    .db("dmmarket_auth_session_state")
    .where("user_id", who.user.id)
    .update({ password_ms: Date.now() - 300001 });
  expect((await register(who, payment("5"))).response.status).toBe(200);
  expect((await run(operator, payment("5"))).response.status).toBe(200);
  await expect(require("../migrations/20261026_add_receivables_actor").down(environment.db)).rejects.toThrow(
    "atribución",
  );
});

test("abono en bolívares guarda la tasa indicada y no usa REF actual para un día pasado", async () => {
  const payload = { ...payment("100"), currency: "BsS" };
  expect((await operator.client.request("/api/receivables/C/preview", { method: "POST", body: payload })).status).toBe(
    400,
  );
  const result = await run(operator, { ...payload, rate: "2.000000" });
  expect(result.response.status).toBe(200);
  expect(result.response.body.submission).toMatchObject({
    rate: "2.000000",
    rateSource: "MANUAL",
    base: "50.0000",
  });
  expect(result.response.body.result).toMatchObject({ actorId: approver.user.id });
  expect((await environment.db("cxc_movimientos").first()).TasaCambio).toBe("2.000000");
});

test("operador y esquema preparados permiten abonar sin interruptores de configuración", async () => {
  const prepared = await startEnvironment({ web: true });
  try {
    await seedSales(prepared.db);
    await seedReceivables(prepared.db);
    await prepareReceivablesWrites(prepared.db);
    const cashier = await prepared.seedUser({
      permissions: [grant("receivables.read"), grant("receivables.payment")],
      enrolled: true,
    });
    const reviewer = await prepared.seedUser({
      permissions: [grant("receivables.read"), grant("receivables.review")],
      enrolled: true,
    });
    const client = prepared.client();
    await client.login(cashier);
    expect(
      (await client.request("/api/auth/mfa", { method: "POST", body: { token: await prepared.token(cashier.secret) } }))
        .status,
    ).toBe(200);
    const status = await client.request("/api/receivables/status");
    expect(status.body.writesAvailable).toBe(true);
    expect(status.body).not.toHaveProperty("writesEnabled");
    const registered = await client.request("/api/receivables/C/payments", {
      method: "POST",
      body: { ...payment("5"), requestId: randomUUID() },
    });
    expect(registered.status).toBe(200);
    expect(registered.body.submission.state).toBe("PENDING");
    expect(Number((await prepared.db("cxc_movimientos").count("* as n").first()).n)).toBe(0);

    const reviewerClient = prepared.client();
    await reviewerClient.login(reviewer);
    expect(
      (
        await reviewerClient.request("/api/auth/mfa", {
          method: "POST",
          body: { token: await prepared.token(reviewer.secret) },
        })
      ).status,
    ).toBe(200);
    const detail = await reviewerClient.request(`/api/receivables/payments/${registered.body.submission.id}`);
    expect(detail.body.proposal.applications.length).toBeGreaterThan(0);
    const approved = await reviewerClient.request(
      `/api/receivables/payments/${registered.body.submission.id}/approve`,
      { method: "POST", body: { snapshot: detail.body.proposal.snapshot } },
    );
    expect(approved.status).toBe(200);
    expect(Number((await prepared.db("cxc_movimientos").count("* as n").first()).n)).toBe(1);
  } finally {
    await prepared.close();
  }
});

test("rechaza registrar o previsualizar un abono con una referencia ya usada", async () => {
  const original = await register(operator, transfer("000770011"));
  expect(original.response.status).toBe(200);
  const duplicate = await register(operator, transfer("770011"));
  expect(duplicate.response.status).toBe(409);
  expect(duplicate.response.body.error.message).toMatch(/referencia ya está registrada/i);
  expect(duplicate.response.body.error.reference).toEqual({
    id: original.response.body.submission.id,
    state: "PENDING",
  });
  const normalized = await register(operator, transfer("77-0011"));
  expect(normalized.response.status).toBe(409);
  expect(normalized.response.body.error.reference).toEqual({
    id: original.response.body.submission.id,
    state: "PENDING",
  });
  const previewDuplicate = await operator.client.request("/api/receivables/C/preview", {
    method: "POST",
    body: transfer("77-0011"),
  });
  expect(previewDuplicate.status).toBe(409);
  expect(previewDuplicate.body.error.reference).toEqual({
    id: original.response.body.submission.id,
    state: "PENDING",
  });
  expect((await register(operator, transfer("770012"))).response.status).toBe(200);
});

test("bloquea la referencia de un abono aprobado y la libera al rechazarlo o anularlo", async () => {
  const approved = await run(operator, transfer("APR-3003"));
  expect(approved.response.status).toBe(200);
  const duplicateApproved = await register(operator, transfer("apr3003"));
  expect(duplicateApproved.response.status).toBe(409);
  expect(duplicateApproved.response.body.error.reference).toEqual({
    id: approved.submissionId,
    state: "APPROVED",
  });

  const rejected = await register(operator, transfer("REJ-1001"));
  const reject = await approver.client.request(
    `/api/receivables/payments/${rejected.response.body.submission.id}/reject`,
    {
      method: "POST",
      body: { reason: "Referencia incorrecta" },
    },
  );
  expect(reject.status).toBe(200);
  expect((await register(operator, transfer("REJ-1001"))).response.status).toBe(200);

  const paid = await run(operator, transfer("VOID-2002", "50"));
  expect(paid.response.status).toBe(200);
  const reversed = await run(operator, {
    type: "void",
    id: paid.response.body.result.movementId,
    reason: "Anular para reutilizar la referencia",
  });
  expect(reversed.response.status).toBe(200);
  expect((await register(operator, transfer("VOID-2002", "50"))).response.status).toBe(200);
});

test("bloquea referencias de movimientos históricos no anulados", async () => {
  await environment.db("cxc_movimientos").insert({
    IdMov: 77,
    Fecha: "2026-01-05 10:00:00",
    IdCliente: "C",
    MonedaPago: "USD",
    TasaCambio: 1,
    MontoPago: 5,
    MontoBase: 5,
    FormaPago: "TRANSFERENCIA",
    Referencia: "LEGACY-77",
    Banco: "Banco sintético",
    Observaciones: null,
  });
  const legacyDuplicate = await register(operator, transfer("legacy77"));
  expect(legacyDuplicate.response.status).toBe(409);
  expect(legacyDuplicate.response.body.error.reference).toBeUndefined();
  await environment.db("cxc_operaciones").insert({
    IdOperacion: randomUUID(),
    IdCliente: "C",
    Tipo: "ANULACION",
    Referencia: 77,
    Huella: randomUUID().replace(/-/g, "").repeat(2),
    Motivo: "Anulación histórica",
    Datos: "{}",
    FechaRegistro: "2026-01-06 10:00:00",
  });
  expect((await register(operator, transfer("LEGACY-77"))).response.status).toBe(200);
});

test("serializa dos registros simultáneos con la misma referencia", async () => {
  const [first, second] = await Promise.all([
    register(operator, transfer("RACE-5005")),
    register(operator, transfer("RACE-5005")),
  ]);
  expect([first.response.status, second.response.status].sort()).toEqual([200, 409]);
  expect(await environment.db("dmmarket_payment_submissions").where("Referencia", "RACE-5005")).toHaveLength(1);
});

test("permite registrar varios abonos sin referencia", async () => {
  expect((await register(operator, payment("10"))).response.status).toBe(200);
  expect((await register(operator, payment("20"))).response.status).toBe(200);
});
