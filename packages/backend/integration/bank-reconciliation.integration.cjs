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

function statementOf(lines) {
  const cents = (value) => Math.round(value * 100);
  const initial = 10000;
  const total = lines.reduce((sum, line) => sum + cents(line.amount), 0);
  let balance = initial;
  const rows = [
    HEADER,
    [
      "15",
      "",
      "SALDO INICIAL",
      "15/12/2026",
      "SI",
      "0,00",
      "0,00",
      bs(initial / 100),
      bs(initial / 100),
      bs((initial + total) / 100),
      bs(total / 100),
      "0,00",
      "0,00",
    ],
  ];
  for (const line of lines) {
    balance += cents(line.amount);
    rows.push([
      line.date.slice(0, 2),
      line.reference,
      line.description || "TRANSFERENCIA RECIBIDA",
      line.date,
      "NC",
      bs(cents(line.amount) / 100),
      "0,00",
      bs(balance / 100),
    ]);
  }
  return workbook(rows);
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

test("guarda todos los créditos y devuelve como sobrantes las líneas sin abono", async () => {
  const run = (await upload(reconciliation, statement())).body.run;
  const stored = await environment.db("dmmarket_bank_statement_lines").orderBy("Id");
  expect(stored).toHaveLength(6);
  expect(stored.some((line) => line.Referencia === "000126")).toBe(false);

  const detail = await reconciliation.client.request(`/api/receivables/conciliation/runs/${run}`);
  expect(detail.body.unused).toHaveLength(6);
  expect(detail.body.unused.map((line) => line.reference).sort()).toEqual([
    "000123",
    "000124",
    "000125",
    "000450",
    "000700",
    "000900",
  ]);

  const matched = abono({ Referencia: "000123", MontoPago: 500, MontoBase: 500, FechaPago: "2026-02-10" });
  await environment.db("dmmarket_payment_submissions").insert(matched);
  const after = await reconciliation.client.request(`/api/receivables/conciliation/runs/${run}`);
  expect(after.body.data.find((row) => row.id === matched.OperacionId)).toMatchObject({
    result: "VERIFIED",
    referenceMatch: "MATCH",
  });
  expect(after.body.unused).toHaveLength(5);
  expect(after.body.unused.find((line) => line.reference === "000123")).toBeUndefined();
  expect(after.body.unused[0]).toMatchObject({
    date: "2026-02-11",
    reference: "000124",
    amount: "1000.0000",
    currency: "BsS",
  });
});

test("una línea sobrante pasa a match verde al registrar un abono que coincide", async () => {
  const run = (await upload(reconciliation, statement())).body.run;
  const before = await reconciliation.client.request(`/api/receivables/conciliation/runs/${run}`);
  expect(before.body.unused.find((line) => line.reference === "000124")).toBeTruthy();

  const { response } = await registerPayment(operator, { amount: "1000", reference: "00124" });
  const id = response.body.submission.id;
  expect(response.body.submission.backing).toMatchObject({ runId: run, reference: "000124" });

  const after = await reconciliation.client.request(`/api/receivables/conciliation/runs/${run}`);
  expect(after.body.data.find((row) => row.id === id)).toMatchObject({
    result: "VERIFIED",
    referenceMatch: "MATCH",
    evidence: { reference: "000124" },
  });
  expect(after.body.unused.find((line) => line.reference === "000124")).toBeUndefined();
  expect(after.body.unused).toHaveLength(before.body.unused.length - 1);
});

test("la referencia del abono coincide con el sufijo del extracto en todos los largos", async () => {
  const lines = [
    { date: "15/12/2026", reference: "9876", amount: 10 },
    { date: "15/12/2026", reference: "000123", amount: 20 },
    { date: "15/12/2026", reference: "0001234", amount: 30 },
    { date: "15/12/2026", reference: "00039942744", amount: 40 },
    { date: "15/12/2026", reference: "1740394506930123456789", amount: 50 },
    { date: "15/12/2026", reference: "REF-ABC-12345", amount: 60 },
    { date: "15/12/2026", reference: "0007001", amount: 70 },
    { date: "15/12/2026", reference: "1234567", amount: 80 },
    { date: "15/12/2026", reference: "5678", amount: 90 },
    { date: "15/12/2026", reference: "5555", amount: 100 },
    { date: "15/12/2026", reference: "11111111", amount: 140 },
    { date: "15/12/2026", reference: "22222222", amount: 140 },
    { date: "10/12/2026", reference: "0001111", amount: 150 },
    { date: "15/12/2026", reference: "9991111", amount: 150 },
    { date: "15/12/2026", reference: "00123", amount: 160 },
  ];
  const cases = [
    ["exacta", { Referencia: "9876", MontoPago: 10, MontoBase: 10 }],
    ["sufijo de 4", { Referencia: "0123", MontoPago: 20, MontoBase: 20 }],
    ["sufijo de 5", { Referencia: "01234", MontoPago: 30, MontoBase: 30 }],
    ["ceros a la izquierda 8 vs 11", { Referencia: "39942744", MontoPago: 40, MontoBase: 40 }],
    ["sufijo largo", { Referencia: "930123456789", MontoPago: 50, MontoBase: 50 }],
    ["normaliza mayúsculas y separadores", { Referencia: "abc-12345", MontoPago: 60, MontoBase: 60 }],
    ["menos de 4 no coincide", { Referencia: "001", MontoPago: 70, MontoBase: 70 }],
    ["subcadena que no es sufijo", { Referencia: "2345", MontoPago: 80, MontoBase: 80 }],
    ["referencia más larga que el banco", { Referencia: "001234", MontoPago: 90, MontoBase: 90 }],
    ["sin referencia", { Referencia: null, MontoPago: 100, MontoBase: 100 }],
    ["prefiere la que coincide entre varias del mismo monto", { Referencia: "2222", MontoPago: 140, MontoBase: 140 }],
    [
      "prefiere la fecha más cercana entre sufijos",
      { Referencia: "1111", MontoPago: 150, MontoBase: 150, FechaPago: "2026-12-14" },
    ],
    ["normaliza a menos de 4", { Referencia: "1-2-3", MontoPago: 160, MontoBase: 160 }],
  ];
  const submissions = cases.map(([, overrides]) => abono({ FechaPago: "2026-12-15", ...overrides }));
  await environment.db("dmmarket_payment_submissions").insert(submissions);
  const run = (await upload(reconciliation, statementOf(lines))).body.run;
  const { body } = await reconciliation.client.request(`/api/receivables/conciliation/runs/${run}`);
  const result = (label) => {
    const index = cases.findIndex(([name]) => name === label);
    return body.data.find((row) => row.id === submissions[index].OperacionId);
  };
  expect(result("exacta")).toMatchObject({
    result: "VERIFIED",
    referenceMatch: "MATCH",
    evidence: { reference: "9876" },
  });
  expect(result("sufijo de 4")).toMatchObject({
    result: "VERIFIED",
    referenceMatch: "MATCH",
    evidence: { reference: "000123" },
  });
  expect(result("sufijo de 5")).toMatchObject({
    result: "VERIFIED",
    referenceMatch: "MATCH",
    evidence: { reference: "0001234" },
  });
  expect(result("ceros a la izquierda 8 vs 11")).toMatchObject({
    result: "VERIFIED",
    referenceMatch: "MATCH",
    evidence: { reference: "00039942744" },
  });
  expect(result("sufijo largo")).toMatchObject({
    result: "VERIFIED",
    referenceMatch: "MATCH",
    evidence: { reference: "1740394506930123456789" },
  });
  expect(result("normaliza mayúsculas y separadores")).toMatchObject({
    result: "VERIFIED",
    referenceMatch: "MATCH",
    evidence: { reference: "REF-ABC-12345" },
  });
  expect(result("menos de 4 no coincide")).toMatchObject({ result: "UNCONFIRMED", referenceMatch: "ABSENT" });
  expect(result("subcadena que no es sufijo")).toMatchObject({ result: "UNCONFIRMED", referenceMatch: "MISMATCH" });
  expect(result("referencia más larga que el banco")).toMatchObject({
    result: "UNCONFIRMED",
    referenceMatch: "MISMATCH",
  });
  expect(result("sin referencia")).toMatchObject({ result: "UNCONFIRMED", referenceMatch: "ABSENT" });
  expect(result("prefiere la que coincide entre varias del mismo monto")).toMatchObject({
    result: "VERIFIED",
    referenceMatch: "MATCH",
    evidence: { reference: "22222222" },
  });
  expect(result("prefiere la fecha más cercana entre sufijos")).toMatchObject({
    result: "VERIFIED",
    referenceMatch: "MATCH",
    evidence: { reference: "9991111" },
  });
  expect(result("normaliza a menos de 4")).toMatchObject({ result: "UNCONFIRMED", referenceMatch: "ABSENT" });
});

test("la pista de referencia también busca por sufijo y respeta el mínimo de 4", async () => {
  const lines = [
    { date: "15/12/2026", reference: "00077777777", amount: 180 },
    { date: "15/12/2026", reference: "0004321", amount: 170 },
    { date: "15/12/2026", reference: "000999", amount: 101 },
  ];
  const cases = [
    ["sufijo con monto distinto", { Referencia: "7777777", MontoPago: 9921, MontoBase: 9921 }],
    ["sufijo de 4 con monto distinto", { Referencia: "4321", MontoPago: 9922, MontoBase: 9922 }],
    ["menos de 4 sin pista", { Referencia: "432", MontoPago: 9923, MontoBase: 9923 }],
    ["coincidencia exacta con monto distinto", { Referencia: "00999", MontoPago: 9924, MontoBase: 9924 }],
    ["sin coincidencia", { Referencia: "55555", MontoPago: 9925, MontoBase: 9925 }],
  ];
  const submissions = cases.map(([, overrides]) => abono({ FechaPago: "2026-12-15", ...overrides }));
  await environment.db("dmmarket_payment_submissions").insert(submissions);
  const run = (await upload(reconciliation, statementOf(lines))).body.run;
  const { body } = await reconciliation.client.request(`/api/receivables/conciliation/runs/${run}`);
  const result = (label) => {
    const index = cases.findIndex(([name]) => name === label);
    return body.data.find((row) => row.id === submissions[index].OperacionId);
  };
  expect(result("sufijo con monto distinto")).toMatchObject({
    result: "UNVERIFIED",
    referenceMatch: null,
    referenceFound: { reference: "00077777777", amount: "180.0000" },
  });
  expect(result("sufijo de 4 con monto distinto")).toMatchObject({
    result: "UNVERIFIED",
    referenceFound: { reference: "0004321", amount: "170.0000" },
  });
  expect(result("menos de 4 sin pista")).toMatchObject({ result: "UNVERIFIED", referenceFound: null });
  expect(result("coincidencia exacta con monto distinto")).toMatchObject({
    result: "UNVERIFIED",
    referenceFound: { reference: "000999", amount: "101.0000" },
  });
  expect(result("sin coincidencia")).toMatchObject({ result: "UNVERIFIED", referenceFound: null });
});

test("el respaldo automático acepta sufijos de cualquier largo y normaliza la referencia", async () => {
  const lines = [
    { date: "15/12/2026", reference: "00039942744", amount: 40 },
    { date: "15/12/2026", reference: "0001234", amount: 30 },
    { date: "15/12/2026", reference: "REF-ABC-12345", amount: 60 },
    { date: "15/12/2026", reference: "0007001", amount: 70 },
    { date: "15/12/2026", reference: "1234567", amount: 80 },
    { date: "15/12/2026", reference: "1234", amount: 90 },
    { date: "15/12/2026", reference: "0004321", amount: 170 },
    { date: "15/12/2026", reference: "0005555", amount: 180 },
  ];
  const run = (await upload(reconciliation, statementOf(lines))).body.run;
  const backingOf = async (overrides) => (await registerPayment(operator, overrides)).response.body.submission.backing;
  expect(await backingOf({ amount: "40", reference: "39942744" })).toMatchObject({
    runId: run,
    reference: "00039942744",
    amount: "40.0000",
  });
  expect(await backingOf({ amount: "30", reference: "01234" })).toMatchObject({ reference: "0001234" });
  expect(await backingOf({ amount: "60", reference: "abc-12345" })).toMatchObject({ reference: "REF-ABC-12345" });
  expect(await backingOf({ amount: "170", reference: "4321" })).toMatchObject({ reference: "0004321" });
  expect(await backingOf({ amount: "70", reference: "001" })).toBeNull();
  expect(await backingOf({ amount: "80", reference: "2345" })).toBeNull();
  expect(await backingOf({ amount: "90", reference: "0015678" })).toBeNull();
  expect(await backingOf({ amount: "181", reference: "5555" })).toBeNull();
  expect(await backingOf({ amount: "40", reference: "2744" })).toBeNull();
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
  const lines = [{ date: "10/02/2026", reference: "123456", amount: 500 }];
  const run = (await upload(reconciliation, statementOf(lines))).body.run;
  const cash = await registerPayment(operator, { method: "TARJETA", reference: "" });
  expect(cash.response.body.submission.backing).toBeNull();
  expect(await environment.db("dmmarket_bank_statement_claims")).toHaveLength(0);
  const first = await registerPayment(operator, { reference: "123456" });
  expect(first.response.body.submission.state).toBe("PENDING");
  expect(first.response.body.submission.backing).toMatchObject({
    runId: run,
    bank: "BANCO DE VENEZUELA",
    currency: "BsS",
    date: "2026-02-10",
    reference: "123456",
    amount: "500.0000",
  });
  const claims = await environment.db("dmmarket_bank_statement_claims");
  expect(claims).toHaveLength(1);
  expect(claims[0]).toMatchObject({ OperacionId: first.id, IdRun: run, ActorId: operator.user.id });

  const detail = await reviewer.client.request(`/api/receivables/payments/${first.id}`);
  expect(detail.status).toBe(200);
  expect(detail.body.submission.backing).toMatchObject({ runId: run, reference: "123456" });

  const second = await registerPayment(operator, { reference: "3456" });
  expect(second.response.body.submission.backing).toBeNull();
  expect(await environment.db("dmmarket_bank_statement_claims")).toHaveLength(1);

  const approve = await reviewer.client.request(`/api/receivables/payments/${first.id}/approve`, {
    method: "POST",
    body: { snapshot: detail.body.proposal.snapshot },
  });
  expect(approve.status).toBe(200);
  expect(approve.body.submission.backing).toMatchObject({ runId: run, reference: "123456" });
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
