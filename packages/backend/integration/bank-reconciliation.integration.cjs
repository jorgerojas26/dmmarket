const { randomUUID } = require("node:crypto");
const XLSX = require("xlsx");
const { startEnvironment } = require("../../../tests/support/auth-environment.cjs");
const { seedSales } = require("../../../tests/support/sales-fixtures.cjs");
const { seedReceivables, prepareReceivablesWrites } = require("../../../tests/support/receivables-fixtures.cjs");

const HEADER = [
  "Día",
  "Referencia",
  "Descripción",
  "Fecha",
  "Tipo de Movimiento",
  "Crédito",
  "Débito",
  "Saldo",
  "Saldo Inicial",
  "Saldo Final",
  "Total Crédito",
  "Todal Débito",
  "Saldo Promedio",
];

const bs = (value) => {
  const [whole, decimals] = Math.abs(value).toFixed(2).split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${value < 0 ? "-" : ""}${grouped},${decimals}`;
};

function workbook(rows) {
  const sheet = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(sheet, XLSX.utils.aoa_to_sheet(rows), "data");
  return XLSX.write(sheet, { type: "buffer", bookType: "xlsx" });
}

function statement(totalCredito = "3.850,00") {
  const row = (date, reference, description, type, credit, debit, balance) => [
    date.slice(0, 2),
    reference,
    description,
    date,
    type,
    credit,
    debit,
    balance,
    "1,20",
    "3.350,00",
    totalCredito,
    "-501,20",
    "0,00",
  ];
  return workbook([
    HEADER,
    row("10/02/2026", "", "SALDO INICIAL", "SI", "0,00", "0,00", "1,20"),
    row("10/02/2026", "000123", "TRANSFERENCIA RECIBIDA", "NC", bs(500), "0,00", bs(501.2)),
    row("11/02/2026", "000124", "TRANSFERENCIA RECIBIDA", "NC", bs(1000), "0,00", bs(1501.2)),
    row("12/02/2026", "000125", "TRANSFERENCIA RECIBIDA", "NC", bs(300), "0,00", bs(1801.2)),
    row("12/02/2026", "000700", "TRANSFERENCIA RECIBIDA", "NC", bs(700), "0,00", bs(2501.2)),
    row("12/02/2026", "000900", "TRANSFERENCIA RECIBIDA", "NC", bs(900), "0,00", bs(3401.2)),
    row("12/02/2026", "000450", "TRANSFERENCIA RECIBIDA", "NC", bs(450), "0,00", bs(3851.2)),
    row("12/02/2026", "000126", "COMISION", "ND", "0,00", bs(-501.2), bs(3350)),
  ]);
}

function march() {
  const row = (date, reference, description, type, credit, debit, balance) => [
    date.slice(0, 2),
    reference,
    description,
    date,
    type,
    credit,
    debit,
    balance,
    "0,00",
    "1.000,00",
    "1.000,00",
    "0,00",
    "0,00",
  ];
  return workbook([
    HEADER,
    row("01/03/2026", "", "SALDO INICIAL", "SI", "0,00", "0,00", "0,00"),
    row("02/03/2026", "000999", "TRANSFERENCIA RECIBIDA", "NC", bs(1000), "0,00", bs(1000)),
  ]);
}

const abono = (overrides = {}) => ({
  OperacionId: randomUUID(),
  IdCliente: "C",
  Estado: "PENDING",
  FechaPago: "2026-02-10",
  MonedaPago: "BsS",
  TasaCambio: 1,
  MontoPago: 500,
  MontoBase: 500,
  FormaPago: "TRANSFERENCIA",
  Referencia: "0123",
  Banco: "Banco sintético",
  Huella: randomUUID().replace(/-/g, "").repeat(2),
  Datos: JSON.stringify({ methodName: "Transferencia" }),
  FechaRegistro: "2026-02-10 10:00:00",
  ...overrides,
});

const grant = (capability) => ({ capability, scope: "global" });

let environment;
let reconciliation;
let reviewer;
let outsider;
let operator;

async function login(permissions) {
  const account = await environment.seedUser({ permissions, enrolled: true });
  const client = environment.client();
  await client.login(account);
  const mfa = await client.request("/api/auth/mfa", {
    method: "POST",
    body: { token: await environment.token(account.secret) },
  });
  expect(mfa.status).toBe(200);
  return { user: account, client };
}

const payment = (overrides = {}) => ({
  type: "payment",
  amount: "500",
  currency: "BsS",
  date: "2026-02-10",
  method: "TRANSFERENCIA",
  reference: "000123",
  bank: "Banco sintético",
  rate: "1.000000",
  ...overrides,
});

async function registerPayment(who, overrides = {}) {
  const requestId = randomUUID();
  const response = await who.client.request("/api/receivables/C/payments", {
    method: "POST",
    body: { ...payment(overrides), requestId },
  });
  expect(response.status).toBe(200);
  return { response, id: response.body.submission.id };
}

const upload = (who, buffer, { filename = "extracto.xlsx", run } = {}) =>
  who.client.request(`/api/receivables/conciliation/statements?filename=${filename}${run ? `&run=${run}` : ""}`, {
    method: "POST",
    headers: { "content-type": "application/octet-stream" },
    body: buffer,
  });

beforeAll(async () => {
  environment = await startEnvironment({ web: true });
  await seedSales(environment.db);
  await seedReceivables(environment.db);
  await prepareReceivablesWrites(environment.db);
  reconciliation = await login([grant("receivables.read"), grant("receivables.reconcile")]);
  reviewer = await login([grant("receivables.read"), grant("receivables.reconcile"), grant("receivables.review")]);
  outsider = await login([grant("receivables.read")]);
  operator = await login([grant("receivables.read"), grant("receivables.payment")]);
});

afterAll(async () => {
  await environment?.close();
});

beforeEach(async () => {
  for (const table of [
    "dmmarket_conciliation_approvals",
    "dmmarket_bank_statement_claims",
    "dmmarket_bank_statement_lines",
    "dmmarket_bank_statements",
    "dmmarket_conciliation_runs",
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

test("cada subida crea una conciliación y se puede consultar aparte", async () => {
  const first = await upload(reconciliation, statement());
  expect(first.status).toBe(200);
  expect(first.body).toMatchObject({ estado: "importado", lineas: 6, repetidas: 0 });
  const run = first.body.run;
  expect(Number.isSafeInteger(run)).toBe(true);

  const detail = await reconciliation.client.request(`/api/receivables/conciliation/runs/${run}`);
  expect(detail.status).toBe(200);
  expect(detail.body.run).toMatchObject({ id: run, files: 1, lines: 6, from: "2026-02-10", to: "2026-02-12" });
  expect(detail.body.statements).toHaveLength(1);

  const repeated = await upload(reconciliation, statement(), { run });
  expect(repeated.body).toMatchObject({ estado: "duplicado", run });
  const listed = await reconciliation.client.request("/api/receivables/conciliation/runs");
  expect(listed.status).toBe(200);
  expect(listed.body.data).toHaveLength(1);
  expect(listed.body.data[0]).toMatchObject({ id: run, files: 1, duplicates: 1, lines: 6 });
});

test("varias subidas en la misma conciliación acumulan archivos y período", async () => {
  const first = await upload(reconciliation, statement());
  const run = first.body.run;
  const second = await upload(reconciliation, march(), { run, filename: "marzo.xlsx" });
  expect(second.body).toMatchObject({ estado: "importado", lineas: 1, run });
  const detail = await reconciliation.client.request(`/api/receivables/conciliation/runs/${run}`);
  expect(detail.body.run).toMatchObject({ files: 2, lines: 7, from: "2026-02-10", to: "2026-03-02" });
  expect(detail.body.statements.map((item) => item.file)).toEqual(["extracto.xlsx", "marzo.xlsx"]);
});

test("el detalle clasifica los abonos del período de esa conciliación", async () => {
  await environment
    .db("dmmarket_payment_submissions")
    .insert([
      abono({ Referencia: "0123" }),
      abono({ Referencia: "000124", MontoPago: 1000, MontoBase: 1000, FechaPago: "2026-02-11" }),
      abono({ Referencia: "5555", MontoPago: 300, MontoBase: 300, FechaPago: "2026-02-12" }),
      abono({ Referencia: null, MontoPago: 700, MontoBase: 700, FechaPago: "2026-02-12" }),
      abono({ Referencia: "000900", MontoPago: 800, MontoBase: 800, FechaPago: "2026-02-12" }),
      abono({ Referencia: "9999", MontoPago: 250, MontoBase: 250, FechaPago: "2026-02-11" }),
      abono({ Referencia: "8888", MontoPago: 950, MontoBase: 950, FechaPago: "2026-03-15" }),
      abono({ Referencia: "0123", FormaPago: "EFECTIVO" }),
      abono({ Referencia: "0123", Estado: "REJECTED" }),
    ]);
  const run = (await upload(reconciliation, statement())).body.run;
  const { body } = await reconciliation.client.request(`/api/receivables/conciliation/runs/${run}`);
  expect(body.deposits).toBeUndefined();
  expect(body.summary).toEqual({ verified: 2, unverified: 5 });
  const verified = body.data
    .filter((row) => row.result === "VERIFIED")
    .map((row) => [row.reference, row.referenceMatch]);
  expect(verified).toEqual([
    ["0123", "MATCH"],
    ["000124", "MATCH"],
  ]);
  const exceptions = body.data
    .filter((row) => row.result !== "VERIFIED")
    .map((row) => `${row.amount} ${row.result}`)
    .sort();
  expect(exceptions).toEqual([
    "250.0000 UNVERIFIED",
    "300.0000 UNCONFIRMED",
    "700.0000 UNCONFIRMED",
    "800.0000 UNVERIFIED",
    "950.0000 UNVERIFIED",
  ]);
  const hint = body.data.find((row) => row.amount === "800.0000");
  expect(hint.referenceFound).toMatchObject({ reference: "000900", amount: "900.0000" });
});

test("la referencia del abono coincide con el sufijo del extracto desde 4 caracteres", async () => {
  await environment
    .db("dmmarket_payment_submissions")
    .insert([
      abono({ Referencia: "00450", MontoPago: 450, MontoBase: 450, FechaPago: "2026-02-12" }),
      abono({ Referencia: "450", MontoPago: 700, MontoBase: 700, FechaPago: "2026-02-12" }),
      abono({ Referencia: "55555", MontoPago: 900, MontoBase: 900, FechaPago: "2026-02-12" }),
    ]);
  const run = (await upload(reconciliation, statement())).body.run;
  const { body } = await reconciliation.client.request(`/api/receivables/conciliation/runs/${run}`);
  const row = (reference) => body.data.find((item) => item.reference === reference);
  expect(row("00450")).toMatchObject({
    result: "VERIFIED",
    referenceMatch: "MATCH",
    evidence: { reference: "000450" },
  });
  expect(row("450")).toMatchObject({ result: "UNCONFIRMED", referenceMatch: "ABSENT" });
  expect(row("55555")).toMatchObject({ result: "UNCONFIRMED", referenceMatch: "MISMATCH" });
});

test("el respaldo automático acepta la referencia del abono como sufijo del extracto", async () => {
  const run = (await upload(reconciliation, statement())).body.run;
  const { response } = await registerPayment(operator, { amount: "450", reference: "00450" });
  expect(response.body.submission.state).toBe("PENDING");
  expect(response.body.submission.backing).toMatchObject({
    runId: run,
    reference: "000450",
    amount: "450.0000",
  });
});

test("aprueba un abono suelto desde la conciliación aunque no tenga respaldo", async () => {
  const suelto = abono({ Referencia: "7777", MontoPago: 150, MontoBase: 150, FechaPago: "2026-02-12" });
  await environment.db("dmmarket_payment_submissions").insert(suelto);
  const run = (await upload(reconciliation, statement())).body.run;
  const detail = await reviewer.client.request(`/api/receivables/payments/${suelto.OperacionId}`);
  expect(detail.body.proposal?.snapshot).toBeTruthy();
  const { status } = await reviewer.client.request(`/api/receivables/payments/${suelto.OperacionId}/approve`, {
    method: "POST",
    body: { snapshot: detail.body.proposal.snapshot, run },
  });

  expect(status).toBe(200);
  expect(
    await environment
      .db("dmmarket_conciliation_approvals")
      .where({ IdRun: run, OperacionId: suelto.OperacionId })
      .first(),
  ).toMatchObject({ OperacionId: suelto.OperacionId });
  const after = await reconciliation.client.request(`/api/receivables/conciliation/runs/${run}`);
  expect(after.body.data.find((row) => row.id === suelto.OperacionId)).toMatchObject({
    result: "UNVERIFIED",
    approval: "APPROVED",
  });
});

test("registrar un abono vincula solo el respaldo de una línea libre y el revisor lo ve", async () => {
  const run = (await upload(reconciliation, statement())).body.run;
  const cash = await registerPayment(operator, { method: "TARJETA" });
  expect(cash.response.body.submission.backing).toBeNull();
  expect(await environment.db("dmmarket_bank_statement_claims")).toHaveLength(0);
  const first = await registerPayment(operator);
  expect(first.response.body.submission.state).toBe("PENDING");
  expect(first.response.body.submission.backing).toMatchObject({
    runId: run,
    bank: "BANCO DE VENEZUELA",
    currency: "BsS",
    date: "2026-02-10",
    reference: "000123",
    amount: "500.0000",
  });
  const claims = await environment.db("dmmarket_bank_statement_claims");
  expect(claims).toHaveLength(1);
  expect(claims[0]).toMatchObject({ OperacionId: first.id, IdRun: run, ActorId: operator.user.id });

  const detail = await reviewer.client.request(`/api/receivables/payments/${first.id}`);
  expect(detail.status).toBe(200);
  expect(detail.body.submission.backing).toMatchObject({ runId: run, reference: "000123" });

  const second = await registerPayment(operator);
  expect(second.response.body.submission.backing).toBeNull();
  expect(await environment.db("dmmarket_bank_statement_claims")).toHaveLength(1);

  const approve = await reviewer.client.request(`/api/receivables/payments/${first.id}/approve`, {
    method: "POST",
    body: { snapshot: detail.body.proposal.snapshot },
  });
  expect(approve.status).toBe(200);
  expect(approve.body.submission.backing).toMatchObject({ runId: run, reference: "000123" });
  expect(
    await environment.db("dmmarket_conciliation_approvals").where({ IdRun: run, OperacionId: first.id }).first(),
  ).toMatchObject({ OperacionId: first.id });
  expect(await environment.db("dmmarket_bank_statement_claims")).toHaveLength(1);
});

test("rechazar un abono libera su respaldo para un registro posterior", async () => {
  const run = (await upload(reconciliation, statement())).body.run;
  const first = await registerPayment(operator);
  expect(first.response.body.submission.backing).toMatchObject({ runId: run });
  const reject = await reviewer.client.request(`/api/receivables/payments/${first.id}/reject`, {
    method: "POST",
    body: { reason: "Referencia incorrecta" },
  });
  expect(reject.status).toBe(200);
  expect(await environment.db("dmmarket_bank_statement_claims")).toHaveLength(0);

  const second = await registerPayment(operator);
  expect(second.response.body.submission.backing).toMatchObject({ runId: run, reference: "000123" });
  expect(await environment.db("dmmarket_bank_statement_claims")).toHaveLength(1);
});

test("lee un extracto de Banesco con monto con signo y sin totales", async () => {
  const csv = [
    "Fecha;Referencia;Concepto;Monto;Saldo",
    "02/10/2026;1740394506930;TRANSFERENCIA RECIBIDA;32.310,85;132.310,85",
    "03/10/2026;1234;PAGO PROVEEDOR;-45.300,00;87.010,85",
    "05/10/2026;5678;TRANSFERENCIA RECIBIDA;10.000,00;97.010,85",
  ].join("\n");
  const { status, body } = await upload(reconciliation, Buffer.from(csv, "utf8"), { filename: "banesco.csv" });
  expect(status).toBe(200);
  expect(body).toMatchObject({
    estado: "importado",
    banco: "BANESCO",
    lineas: 2,
    desde: "2026-10-02",
    hasta: "2026-10-05",
  });
});

test("lee un extracto de Bancaribe separado por comas con débitos y créditos", async () => {
  const csv = [
    "Fecha de Operación,Referencia,Concepto,Tipo de movimiento,Crédito,Débito,Saldo Disponible",
    "02/10/2026,1740394506930,TRANSF RECIBIDA,Credito,32310.85,,132310.85",
    "03/10/2026,1234,PAGO,Debito,,45300.00,87010.85",
  ].join("\n");
  const { status, body } = await upload(reconciliation, Buffer.from(csv, "utf8"), { filename: "bancaribe.csv" });
  expect(status).toBe(200);
  expect(body).toMatchObject({
    estado: "importado",
    banco: "BANCARIBE",
    lineas: 1,
    desde: "2026-10-02",
    hasta: "2026-10-03",
  });
});

test("rechaza un extracto cuyo saldo corrido no cuadra", async () => {
  const csv = [
    "Fecha;Referencia;Monto;Saldo",
    "02/10/2026;1740394506930;10.000,00;100.000,00",
    "03/10/2026;1234;5.000,00;90.000,00",
  ].join("\n");
  const { body } = await upload(reconciliation, Buffer.from(csv, "utf8"), { filename: "roto.csv" });
  expect(body.estado).toBe("invalido");
  expect(body.mensaje).toMatch(/no cuadra/i);
});

test("verifica abonos fuera del período del extracto si el crédito está", async () => {
  const viejo = abono({ Referencia: "0123", FechaPago: "2025-11-20" });
  await environment.db("dmmarket_payment_submissions").insert(viejo);
  const run = (await upload(reconciliation, statement())).body.run;
  const { body } = await reconciliation.client.request(`/api/receivables/conciliation/runs/${run}`);
  expect(body.data.find((row) => row.id === viejo.OperacionId)).toMatchObject({
    result: "VERIFIED",
    referenceMatch: "MATCH",
  });
});

test("aprueba en masa solo lo verificado y lo registra en la conciliación", async () => {
  const verified = abono({ Referencia: "0123" });
  const unconfirmed = abono({ Referencia: "5555", MontoPago: 300, MontoBase: 300, FechaPago: "2026-02-12" });
  const decided = abono({ Referencia: "000700", MontoPago: 700, MontoBase: 700, FechaPago: "2026-02-12" });
  await environment
    .db("dmmarket_payment_submissions")
    .insert([verified, unconfirmed, { ...decided, Estado: "APPROVED" }]);
  const run = (await upload(reconciliation, statement())).body.run;
  const ids = [verified.OperacionId, unconfirmed.OperacionId, decided.OperacionId];
  const acta = (await reconciliation.client.request(`/api/receivables/conciliation/runs/${run}`)).body.summary;
  expect(acta).toEqual({ verified: 1, unverified: 1 });
  const approve = (who, body) => who.client.request("/api/receivables/conciliation/approve", { method: "POST", body });

  expect((await approve(reconciliation, { ids, run })).status).toBe(403);

  const { status, body } = await approve(reviewer, { ids, run });
  expect(status).toBe(200);
  expect(body.approved).toEqual([
    { id: verified.OperacionId, currency: "BsS", applied: "300.0000", excess: "200.0000" },
  ]);
  expect(body.failed).toEqual([
    { id: unconfirmed.OperacionId, client: "Cliente sintético", message: "El banco no respalda este abono." },
  ]);
  expect(body.skipped).toEqual([{ id: decided.OperacionId, message: "El abono ya no está pendiente." }]);

  const after = await reconciliation.client.request(`/api/receivables/conciliation/runs/${run}`);
  expect(after.body.summary).toEqual(acta);

  const stored = await environment
    .db("dmmarket_payment_submissions")
    .where("OperacionId", verified.OperacionId)
    .first();
  expect(stored.Estado).toBe("APPROVED");
  expect(await environment.db("cxc_movimientos")).toHaveLength(1);
  expect(await environment.db("dmmarket_conciliation_approvals").where("IdRun", run).first()).toMatchObject({
    OperacionId: verified.OperacionId,
    Aplicado: "300.0000",
    Excedente: "200.0000",
  });
  expect(
    await environment.db("dmmarket_bank_statement_claims").where("OperacionId", verified.OperacionId).first(),
  ).toMatchObject({ IdRun: run });
  expect(
    await environment.db("dmmarket_bank_statement_claims").where("OperacionId", unconfirmed.OperacionId).first(),
  ).toBeUndefined();
  expect(
    await environment
      .db("dmmarket_auth_events")
      .where({ action: "receivables.approved", reason: verified.OperacionId })
      .first(),
  ).toMatchObject({ actor_id: reviewer.user.id });

  const detail = await reviewer.client.request(`/api/receivables/conciliation/runs/${run}`);
  expect(detail.body.approvals).toEqual([
    expect.objectContaining({ id: verified.OperacionId, amount: "500.0000", applied: "300.0000" }),
  ]);
  const listed = await reviewer.client.request("/api/receivables/conciliation/runs");
  expect(listed.body.data[0]).toMatchObject({ id: run, approved: 1, applied: "300.0000" });
});

test("rechaza un extracto descuadrado y exige permiso para conciliar", async () => {
  const broken = await upload(reconciliation, statement("1.700,00"));
  expect(broken.status).toBe(200);
  expect(broken.body.estado).toBe("invalido");
  expect(broken.body.mensaje).toMatch(/no cuadra/);
  expect(await environment.db("dmmarket_bank_statements")).toHaveLength(0);

  expect((await upload(outsider, statement())).status).toBe(403);
  expect((await outsider.client.request("/api/receivables/conciliation/runs")).status).toBe(200);
});
