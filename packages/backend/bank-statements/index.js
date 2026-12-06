const { createHash } = require("node:crypto");
const XLSX = require("xlsx");
const { Money, fail } = require("../utils/receivables-money");

const FORMATS = [
  {
    id: "bdv-nacional",
    banco: "BANCO DE VENEZUELA",
    moneda: "BsS",
    columns: {
      fecha: ["fecha"],
      referencia: ["referencia"],
      descripcion: ["descripcion"],
      credito: ["credito"],
      debito: ["debito"],
      saldo: ["saldo"],
      totalCredito: ["total credito"],
      totalDebito: ["total debito", "todal debito"],
      saldoInicial: ["saldo inicial"],
      saldoFinal: ["saldo final"],
    },
  },
];

const HEADER_SCAN = 25;

const plain = (value) =>
  String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

const clean = (value) =>
  String(value ?? "")
    .replace(/\s+/g, " ")
    .trim();

const pad = (value) => String(Number(value)).padStart(2, "0");

const dayOf = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

function day(value) {
  if (value instanceof Date && Number.isFinite(value.getTime())) return dayOf(value);
  const text = clean(value);
  const local = text.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (local) {
    const [year, month, date] = [Number(local[3]), Number(local[2]), Number(local[1])];
    const parsed = new Date(Date.UTC(year, month - 1, date));
    if (parsed.getUTCFullYear() !== year || parsed.getUTCMonth() !== month - 1 || parsed.getUTCDate() !== date)
      fail(`El extracto trae una fecha que no existe: ${text}.`);
    return `${year}-${pad(month)}-${pad(date)}`;
  }
  const iso = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (iso) return `${iso[1]}-${pad(iso[2])}-${pad(iso[3])}`;
  fail(`El extracto trae una fecha con formato desconocido: ${text}.`);
}

function separated(digits) {
  const commas = (digits.match(/,/g) || []).length;
  const dots = (digits.match(/\./g) || []).length;
  if (commas && dots)
    return digits.lastIndexOf(",") > digits.lastIndexOf(".")
      ? digits.replace(/\./g, "").replace(",", ".")
      : digits.replace(/,/g, "");
  if (commas > 1) return digits.replace(/,/g, "");
  if (dots > 1) return digits.replace(/\./g, "");
  if (commas === 1) return digits.replace(",", ".");
  if (dots === 1) {
    const [whole, decimals] = digits.split(".");
    return decimals.length === 3 && whole.length <= 3 ? digits.replace(".", "") : digits;
  }
  return digits;
}

function amount(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") return Number.isFinite(value) ? new Money(value) : null;
  const text = clean(value).replace(/[\s\u00a0]/g, "");
  if (!text) return null;
  const sign = text.startsWith("-") ? "-" : "";
  const digits = text.replace(/^[+-]/, "");
  if (!/^\d[\d.,]*$/.test(digits)) fail(`El extracto trae un importe con formato desconocido: ${text}.`);
  const normalized = separated(digits);
  if (!/^\d{1,14}(?:\.\d{1,4})?$/.test(normalized))
    fail(`El extracto trae un importe con formato desconocido: ${text}.`);
  return new Money(`${sign}${normalized}`);
}

function header(rows, format) {
  for (let index = 0; index < Math.min(rows.length, HEADER_SCAN); index++) {
    const labels = new Map((rows[index] || []).map((cell, column) => [plain(cell), column]));
    const columns = {};
    for (const [key, aliases] of Object.entries(format.columns)) {
      const found = aliases.map((alias) => labels.get(alias)).find((column) => column !== undefined);
      if (found === undefined) break;
      columns[key] = found;
    }
    if (Object.keys(columns).length === Object.keys(format.columns).length) return { index, columns };
  }
  return null;
}

function sheets(buffer) {
  const workbook = XLSX.read(buffer, { type: "buffer", cellDates: true });
  return workbook.SheetNames.map((name) =>
    XLSX.utils.sheet_to_json(workbook.Sheets[name], { header: 1, raw: true, defval: null, blankrows: false }),
  );
}

function parse(format, rows, start) {
  const cell = (row, key) => row[start.columns[key]] ?? null;
  const lines = [];
  const totals = { inicial: null, final: null, credito: null, debito: null };
  let credit = new Money(0);
  let debit = new Money(0);
  let since = null;
  let until = null;
  for (const row of rows.slice(start.index + 1)) {
    if (!row || row.every((value) => value === null || String(value).trim() === "")) continue;
    const fecha = day(cell(row, "fecha"));
    const reference = clean(cell(row, "referencia")).slice(0, 60);
    const description = clean(cell(row, "descripcion")).slice(0, 180);
    const balance = amount(cell(row, "saldo"));
    const credited = amount(cell(row, "credito"));
    const debited = amount(cell(row, "debito"));
    if (!totals.inicial && amount(cell(row, "saldoInicial"))) {
      totals.inicial = amount(cell(row, "saldoInicial"));
      totals.final = amount(cell(row, "saldoFinal"));
      totals.credito = amount(cell(row, "totalCredito"));
      totals.debito = amount(cell(row, "totalDebito"));
    }
    if (credited) credit = credit.plus(credited);
    if (debited) debit = debit.plus(debited);
    if (!since || fecha < since) since = fecha;
    if (!until || fecha > until) until = fecha;
    if (!credited || credited.lte(0)) continue;
    lines.push({
      Fecha: fecha,
      Referencia: reference,
      Descripcion: description,
      Monto: credited.toFixed(4),
      Huella: createHash("sha256")
        .update(
          [format.banco, format.moneda, fecha, reference, credited.toFixed(4), balance?.toFixed(4) ?? ""].join("|"),
        )
        .digest("hex"),
    });
  }
  if (!since) fail("El extracto no tiene movimientos legibles.");
  if (!totals.inicial)
    fail("El extracto no trae los totales del período, así que no se puede verificar que esté completo.");
  if (!credit.eq(totals.credito))
    fail(
      `El extracto no cuadra: los créditos suman ${credit.toFixed(2)} y el archivo declara ${totals.credito.toFixed(2)}.`,
    );
  if (!debit.eq(totals.debito))
    fail(
      `El extracto no cuadra: los débitos suman ${debit.toFixed(2)} y el archivo declara ${totals.debito.toFixed(2)}.`,
    );
  if (!totals.inicial.plus(totals.credito).plus(totals.debito).eq(totals.final))
    fail("El extracto no cuadra: el saldo inicial más los movimientos no da el saldo final. Puede estar incompleto.");
  return { formato: format.id, banco: format.banco, moneda: format.moneda, desde: since, hasta: until, lines };
}

function read(buffer) {
  for (const rows of sheets(buffer)) {
    for (const format of FORMATS) {
      const start = header(rows, format);
      if (start) return parse(format, rows, start);
    }
  }
  fail("No se reconoce el formato del extracto. Envía el archivo tal como lo descarga el banco.");
}

module.exports = { read, FORMATS };
