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

const TOTAL_CREDIT = "3.850,00";
const TOTAL_DEBIT = "-501,20";

const bs = (value) => {
  const [whole, decimals] = Math.abs(value).toFixed(2).split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${value < 0 ? "-" : ""}${grouped},${decimals}`;
};

function statement(totalCredito = TOTAL_CREDIT) {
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
    TOTAL_DEBIT,
    "0,00",
  ];
  const rows = [
    HEADER,
    row("10/02/2026", "", "SALDO INICIAL", "SI", "0,00", "0,00", "1,20"),
    row("10/02/2026", "000123", "TRANSFERENCIA RECIBIDA", "NC", bs(500), "0,00", bs(501.2)),
    row("11/02/2026", "000124", "TRANSFERENCIA RECIBIDA", "NC", bs(1000), "0,00", bs(1501.2)),
    row("12/02/2026", "000125", "TRANSFERENCIA RECIBIDA", "NC", bs(300), "0,00", bs(1801.2)),
    row("12/02/2026", "000700", "TRANSFERENCIA RECIBIDA", "NC", bs(700), "0,00", bs(2501.2)),
    row("12/02/2026", "000900", "TRANSFERENCIA RECIBIDA", "NC", bs(900), "0,00", bs(3401.2)),
    row("12/02/2026", "000450", "TRANSFERENCIA RECIBIDA", "NC", bs(450), "0,00", bs(3851.2)),
    row("12/02/2026", "000126", "COMISION", "ND", "0,00", bs(-501.2), bs(3350)),
  ];
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), "data");
  return XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });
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
  Referencia: "123",
  Banco: "BANCO DE VENEZUELA",
  Huella: randomUUID().replace(/-/g, "").repeat(2),
  Datos: JSON.stringify({ methodName: "Transferencia" }),
  FechaRegistro: "2026-02-10 10:00:00",
  ...overrides,
});

const grant = (capability) => ({ capability, scope: "global" });

let environment;
let reconciliation;
let outsider;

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

const upload = (who, buffer, filename = "extracto.xlsx") =>
  who.client.request(`/api/receivables/conciliation/statements?filename=${filename}`, {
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
  outsider = await login([grant("receivables.read")]);
});

afterAll(async () => {
  await environment?.close();
});

beforeEach(async () => {
  await environment.db("dmmarket_bank_statement_lines").del();
  await environment.db("dmmarket_bank_statements").del();
  await environment.db("dmmarket_payment_submissions").del();
});

test("importa el extracto y no lo duplica al reintentar", async () => {
  const first = await upload(reconciliation, statement());
  expect(first.status).toBe(200);
  expect(first.body).toMatchObject({
    archivo: "extracto.xlsx",
    estado: "importado",
    banco: "BANCO DE VENEZUELA",
    moneda: "BsS",
    desde: "2026-02-10",
    hasta: "2026-02-12",
    lineas: 6,
    repetidas: 0,
  });
  const repeated = await upload(reconciliation, statement());
  expect(repeated.status).toBe(200);
  expect(repeated.body.estado).toBe("duplicado");
  expect(await environment.db("dmmarket_bank_statements")).toHaveLength(1);
  expect(await environment.db("dmmarket_bank_statement_lines")).toHaveLength(6);
});

test("verifica por referencia y trata la coincidencia de importe como débil", async () => {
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
  await upload(reconciliation, statement());
  const { status, body } = await reconciliation.client.request("/api/receivables/conciliation");
  expect(status).toBe(200);
  expect(body.summary).toEqual({ abonos: 7, verified: 2, unconfirmed: 2, unverified: 2, uncovered: 1 });
  const seen = (reference) => body.data.find((row) => row.reference === reference);
  const amount = (value) => body.data.find((row) => row.amount === value);
  expect(seen("0123")).toMatchObject({
    result: "VERIFIED",
    referenceMatch: "MATCH",
    approval: "PENDING",
    amount: "500.0000",
    currency: "BsS",
    methodName: "Transferencia",
  });
  expect(seen("0123").evidence).toMatchObject({ date: "2026-02-10", reference: "000123" });
  expect(amount("1000.0000")).toMatchObject({ result: "VERIFIED", referenceMatch: "MATCH" });
  expect(amount("1000.0000").evidence.reference).toBe("000124");
  expect(seen("5555")).toMatchObject({ result: "UNCONFIRMED", referenceMatch: "MISMATCH" });
  expect(seen("5555").evidence.reference).toBe("000125");
  expect(amount("700.0000")).toMatchObject({ result: "UNCONFIRMED", referenceMatch: "ABSENT" });
  expect(seen("000900")).toMatchObject({ result: "UNVERIFIED", referenceMatch: null });
  const hint = amount("800.0000");
  expect(hint).toMatchObject({ result: "UNVERIFIED", referenceMatch: null });
  expect(hint.referenceFound).toEqual({ date: "2026-02-12", reference: "000900", amount: "900.0000", currency: "BsS" });
  expect(seen("9999")).toMatchObject({ result: "UNVERIFIED", referenceMatch: null, referenceFound: null });
  expect(seen("8888")).toMatchObject({ result: "UNCOVERED", referenceMatch: null });
  expect(body.coverage).toEqual([{ moneda: "BsS", ranges: [{ from: "2026-02-10", to: "2026-02-12" }] }]);
  expect(body.deposits.count).toBe(2);
  expect(body.deposits.data.map((row) => row.amount).sort()).toEqual(["450.0000", "900.0000"]);
});

test("rechaza un extracto descuadrado y exige el permiso de conciliación", async () => {
  const broken = await upload(reconciliation, statement("1.700,00"));
  expect(broken.status).toBe(200);
  expect(broken.body.estado).toBe("invalido");
  expect(broken.body.mensaje).toMatch(/no cuadra/);
  expect(await environment.db("dmmarket_bank_statements")).toHaveLength(0);

  expect((await upload(outsider, statement())).status).toBe(403);
  expect(await environment.db("dmmarket_bank_statements")).toHaveLength(0);
  expect((await outsider.client.request("/api/receivables/conciliation")).status).toBe(200);
});
