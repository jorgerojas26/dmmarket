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
  {
    id: "banesco",
    banco: "BANESCO",
    moneda: "BsS",
    columns: {
      fecha: ["fecha", "fecha movimiento", "fecha valor", "fecha de la transaccion"],
      referencia: ["referencia", "numero de referencia", "nro referencia", "nro. referencia"],
      descripcion: ["descripcion", "concepto", "detalle", "movimiento", "descripcion del movimiento"],
      monto: ["monto", "importe", "monto movimiento"],
      saldo: ["saldo", "saldo actual", "saldo disponible"],
    },
  },
  {
    id: "bancaribe",
    banco: "BANCARIBE",
    moneda: "BsS",
    columns: {
      fecha: ["fecha de operacion", "fecha"],
      referencia: ["referencia", "referencia bancaria"],
      descripcion: ["concepto", "descripcion", "memo"],
      credito: ["credito", "abono", "deposito", "creditos"],
      debito: ["debito", "cargo", "retiro", "debitos"],
      monto: ["monto", "importe"],
      saldo: ["saldo disponible", "saldo real", "saldo"],
    },
  },
];

const HEADER_SCAN = 25;

const printable = (value) => String(value ?? "").replace(/^\uFEFF/, "");

const plain = (value) =>
  printable(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

const clean = (value) => printable(value).replace(/\s+/g, " ").trim();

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
  const iso = text.match(/^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})$/);
  if (iso) {
    const [year, month, date] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
    const parsed = new Date(Date.UTC(year, month - 1, date));
    if (parsed.getUTCFullYear() !== year || parsed.getUTCMonth() !== month - 1 || parsed.getUTCDate() !== date)
      fail(`El extracto trae una fecha que no existe: ${text}.`);
    return `${year}-${pad(month)}-${pad(date)}`;
  }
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
    if (!labels.size) continue;
    const columns = {};
    for (const [key, aliases] of Object.entries(format.columns)) {
      const found = aliases.map((alias) => labels.get(alias)).find((column) => column !== undefined);
      if (found !== undefined) columns[key] = found;
    }
    if (columns.fecha === undefined || columns.referencia === undefined) continue;
    if (columns.credito === undefined && columns.monto === undefined) continue;
    return { index, columns, score: Object.keys(columns).length };
  }
  return null;
}

const binary = (buffer) => (buffer[0] === 0x50 && buffer[1] === 0x4b) || (buffer[0] === 0xd0 && buffer[1] === 0xcf);

function sheets(buffer) {
  const workbook = binary(buffer)
    ? XLSX.read(buffer, { type: "buffer", cellDates: true })
    : (() => {
        const utf8 = buffer.toString("utf8");
        return XLSX.read(utf8.includes("\uFFFD") ? buffer.toString("latin1") : utf8, { type: "string", raw: true });
      })();
  return workbook.SheetNames.map((name) =>
    XLSX.utils.sheet_to_json(workbook.Sheets[name], { header: 1, raw: true, defval: null, blankrows: false }),
  );
}

function parse(format, rows, start) {
  const cell = (row, key) => (start.columns[key] === undefined ? null : (row[start.columns[key]] ?? null));
  const lines = [];
  const totals = { inicial: null, final: null, credito: null, debito: null };
  let credit = new Money(0);
  let debit = new Money(0);
  let since = null;
  let until = null;
  let previous = null;
  const declaredTotals = ["saldoInicial", "totalCredito", "totalDebito", "saldoFinal"].every(
    (key) => start.columns[key] !== undefined,
  );
  for (const row of rows.slice(start.index + 1)) {
    if (!row || row.every((value) => value === null || String(value).trim() === "")) continue;
    const fecha = cell(row, "fecha") ? day(cell(row, "fecha")) : null;
    const reference = clean(cell(row, "referencia")).slice(0, 60);
    const description = clean(cell(row, "descripcion")).slice(0, 180);
    const balance = amount(cell(row, "saldo"));
    let credited = amount(cell(row, "credito"));
    let debited = amount(cell(row, "debito"));
    const signed = amount(cell(row, "monto"));
    if (credited === null && debited === null && signed !== null) {
      if (signed.gt(0)) credited = signed;
      else if (signed.lt(0)) debited = signed.abs();
    }
    if (debited?.lt(0)) debited = debited.abs();
    if (!totals.inicial && amount(cell(row, "saldoInicial"))) {
      totals.inicial = amount(cell(row, "saldoInicial"));
      totals.final = amount(cell(row, "saldoFinal"));
      totals.credito = amount(cell(row, "totalCredito"));
      totals.debito = amount(cell(row, "totalDebito"));
    }
    if (credited) credit = credit.plus(credited);
    if (debited) debit = debit.plus(debited);
    if (fecha) {
      since = !since || fecha < since ? fecha : since;
      until = !until || fecha > until ? fecha : until;
    }
    if (balance && (credited || debited)) {
      const expected = previous ? previous.plus(credited || new Money(0)).minus(debited || new Money(0)) : null;
      if (!declaredTotals && expected && !expected.eq(balance))
        fail(
          `El extracto no cuadra: el saldo de ${fecha ? fecha : "un movimiento"} no coincide con el movimiento anterior.`,
        );
      previous = balance;
    }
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
  if (totals.inicial) {
    const declaredCredit = totals.credito.abs();
    const declaredDebit = totals.debito.abs();
    if (!credit.eq(declaredCredit))
      fail(
        `El extracto no cuadra: los créditos suman ${credit.toFixed(2)} y el archivo declara ${declaredCredit.toFixed(2)}.`,
      );
    if (!debit.eq(declaredDebit))
      fail(
        `El extracto no cuadra: los débitos suman ${debit.toFixed(2)} y el archivo declara ${declaredDebit.toFixed(2)}.`,
      );
    if (!totals.inicial.plus(declaredCredit).minus(declaredDebit).eq(totals.final))
      fail("El extracto no cuadra: el saldo inicial más los movimientos no da el saldo final. Puede estar incompleto.");
  }
  return { formato: format.id, banco: format.banco, moneda: format.moneda, desde: since, hasta: until, lines };
}

function read(buffer) {
  const candidates = [];
  for (const rows of sheets(buffer)) {
    for (const format of FORMATS) {
      const start = header(rows, format);
      if (start) candidates.push({ rows, format, start });
    }
  }
  const best = candidates.sort((left, right) => right.start.score - left.start.score)[0];
  if (best) return parse(best.format, best.rows, best.start);
  const sample = sheets(buffer)
    .map((rows) => rows.find((row) => (row || []).filter((value) => String(value ?? "").trim()).length >= 3) || [])
    .find((row) => row.length);
  const seen = (sample || [])
    .map((value) => clean(value))
    .filter(Boolean)
    .slice(0, 12)
    .join(" · ");
  fail(
    `No se reconoce el formato del extracto.${seen ? ` Las columnas del archivo son: ${seen}.` : ""} Descárgalo con encabezado y envíalo tal como lo entrega el banco.`,
  );
}

module.exports = { read, FORMATS };
