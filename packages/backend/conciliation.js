const { createHash } = require("node:crypto");
const { dateOnly, timestamp } = require("./receivables");
const { Money, fail, fixed } = require("./utils/receivables-money");
const { read: readStatement } = require("./bank-statements");

const CASH_METHODS = ["EFECTIVO", "TARJETA", "OTRO"];
const RESULTS = ["all", "decision", "verified", "unconfirmed", "unverified", "uncovered", "unsupported"];
const MARGIN_DAYS = 7;

function integer(value, fallback, max = 10000) {
  if (value === undefined || value === null || value === "") return fallback;
  if (!/^\d+$/.test(String(value))) fail("Número de página no válido.");
  const result = Number(value);
  if (!Number.isSafeInteger(result) || result < 1 || result > max) fail("Número de página no válido.");
  return result;
}

function shift(date, days) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

const apart = (left, right) => Math.abs(Date.parse(`${left}T00:00:00Z`) - Date.parse(`${right}T00:00:00Z`));

const reference = (value) =>
  String(value ?? "")
    .trim()
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, "");

function sameReference(target, found) {
  if (target.length < 4 || !found) return false;
  return target.length === 4 ? found.endsWith(target) : found === target;
}

const compare = (left, right) => {
  for (let index = 0; index < left.length; index++) if (left[index] !== right[index]) return left[index] - right[index];
  return 0;
};

function methodName(data) {
  try {
    return JSON.parse(data)?.methodName || null;
  } catch {
    return null;
  }
}

function coverageOf(statements) {
  const byCurrency = new Map();
  for (const statement of statements) {
    const ranges = byCurrency.get(statement.Moneda) || [];
    ranges.push({ from: dateOnly(statement.Desde), to: dateOnly(statement.Hasta) });
    byCurrency.set(statement.Moneda, ranges);
  }
  for (const [currency, ranges] of byCurrency) {
    const sorted = [...ranges].sort((left, right) => (left.from < right.from ? -1 : left.from > right.from ? 1 : 0));
    const merged = [];
    for (const range of sorted) {
      const last = merged[merged.length - 1];
      if (last && range.from <= shift(last.to, 1)) last.to = range.to > last.to ? range.to : last.to;
      else merged.push({ ...range });
    }
    byCurrency.set(currency, merged);
  }
  return byCurrency;
}

const covered = (coverage, currency, date) =>
  (coverage.get(currency) || []).some((range) => date >= range.from && date <= range.to);

function pick(abono, candidates) {
  const target = reference(abono.Referencia);
  const score = (line) => [
    sameReference(target, reference(line.Referencia)) ? 0 : 1,
    apart(dateOnly(line.Fecha), dateOnly(abono.FechaPago)),
    line.Id,
  ];
  return [...candidates].sort((left, right) => compare(score(left), score(right)))[0] || null;
}

function reconcile(abonos, lines, coverage) {
  const index = new Map();
  const byReference = new Map();
  for (const line of lines) {
    const key = `${line.Moneda}|${fixed(line.Monto)}`;
    if (!index.has(key)) index.set(key, []);
    index.get(key).push(line);
    const target = reference(line.Referencia);
    if (target.length < 5) continue;
    if (!byReference.has(target)) byReference.set(target, []);
    byReference.get(target).push(line);
  }
  const used = new Set();
  const data = abonos.map((abono) => {
    const candidates = (index.get(`${abono.MonedaPago}|${fixed(abono.MontoPago)}`) || []).filter(
      (line) => !used.has(line.Id),
    );
    const line = pick(abono, candidates);
    if (line) used.add(line.Id);
    const date = dateOnly(abono.FechaPago);
    const target = reference(abono.Referencia);
    const matched = line ? sameReference(target, reference(line.Referencia)) : false;
    const result = line
      ? matched
        ? "VERIFIED"
        : "UNCONFIRMED"
      : covered(coverage, abono.MonedaPago, date)
        ? "UNVERIFIED"
        : "UNCOVERED";
    const found =
      !line && result === "UNVERIFIED" && target.length > 4
        ? pick(
            abono,
            (byReference.get(target) || []).filter((candidate) => !used.has(candidate.Id)),
          )
        : null;
    return {
      id: abono.OperacionId,
      client: { id: abono.IdCliente, name: abono.clientName || abono.IdCliente },
      date,
      method: abono.FormaPago,
      methodName: methodName(abono.Datos) || abono.FormaPago,
      reference: abono.Referencia || null,
      bank: abono.Banco || null,
      approval: abono.Estado,
      amount: fixed(abono.MontoPago),
      currency: abono.MonedaPago,
      result,
      referenceMatch: line ? (matched ? "MATCH" : target.length < 4 ? "ABSENT" : "MISMATCH") : null,
      evidence: line
        ? { date: dateOnly(line.Fecha), reference: line.Referencia || null, description: line.Descripcion || null }
        : null,
      referenceFound: found
        ? {
            date: dateOnly(found.Fecha),
            reference: found.Referencia || null,
            amount: fixed(found.Monto),
            currency: found.Moneda,
          }
        : null,
    };
  });
  return { data, unused: lines.filter((line) => !used.has(line.Id)) };
}

function createConciliation({ db, now = () => new Date(), actorId = null }) {
  async function available() {
    const tables = await Promise.all(
      ["dmmarket_bank_statements", "dmmarket_bank_statement_lines"].map((table) => db.schema.hasTable(table)),
    );
    if (tables.every(Boolean)) return;
    throw Object.assign(new Error("La conciliación bancaria todavía no está preparada en esta base de datos."), {
      status: 503,
      code: "CXC_SCHEMA_UNAVAILABLE",
    });
  }

  async function importStatement(buffer, filename) {
    await available();
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) fail("Envía el archivo del extracto.");
    const huella = createHash("sha256").update(buffer).digest("hex");
    const stored = await db("dmmarket_bank_statements").where("Huella", huella).first();
    if (stored)
      return {
        archivo: stored.Archivo,
        estado: "duplicado",
        banco: stored.Banco,
        moneda: stored.Moneda,
        desde: dateOnly(stored.Desde),
        hasta: dateOnly(stored.Hasta),
      };
    let parsed;
    try {
      parsed = readStatement(buffer);
    } catch (error) {
      return { archivo: filename, estado: "invalido", mensaje: error.message };
    }
    try {
      return await db.transaction(async (connection) => {
        const [Id] = await connection("dmmarket_bank_statements").insert({
          Archivo: filename,
          Huella: huella,
          Banco: parsed.banco,
          Moneda: parsed.moneda,
          Desde: parsed.desde,
          Hasta: parsed.hasta,
          ImportadoPor: typeof actorId === "string" ? actorId : null,
          FechaRegistro: timestamp(now()).slice(0, 19),
        });
        const known = parsed.lines.length
          ? new Set(
              await connection("dmmarket_bank_statement_lines")
                .whereIn(
                  "Huella",
                  parsed.lines.map((line) => line.Huella),
                )
                .pluck("Huella"),
            )
          : new Set();
        const fresh = parsed.lines.filter((line) => !known.has(line.Huella));
        if (fresh.length)
          await connection("dmmarket_bank_statement_lines").insert(fresh.map((line) => ({ ...line, IdStatement: Id })));
        return {
          archivo: filename,
          estado: "importado",
          banco: parsed.banco,
          moneda: parsed.moneda,
          desde: parsed.desde,
          hasta: parsed.hasta,
          lineas: fresh.length,
          repetidas: parsed.lines.length - fresh.length,
        };
      });
    } catch (error) {
      if (error.code !== "ER_DUP_ENTRY") throw error;
      return { archivo: filename, estado: "duplicado" };
    }
  }

  async function state() {
    await available();
    const statements = await db("dmmarket_bank_statements")
      .select("Archivo", "Banco", "Moneda", "Desde", "Hasta")
      .orderBy("Id");
    const coverage = coverageOf(statements);
    const periods = [...coverage.values()].flat();
    const starts = periods.map((range) => range.from).sort();
    const ends = periods.map((range) => range.to).sort();
    const first = starts[0] || null;
    const last = ends.length ? ends[ends.length - 1] : null;
    const query = () =>
      db("dmmarket_payment_submissions as s")
        .leftJoin("clientes as c", "c.IdCliente", "s.IdCliente")
        .whereNotIn("s.FormaPago", CASH_METHODS)
        .orderBy("s.FechaPago")
        .orderBy("s.Id")
        .select(
          "s.Id",
          "s.OperacionId",
          "s.IdCliente",
          "s.FechaPago",
          "s.MonedaPago",
          "s.MontoPago",
          "s.FormaPago",
          "s.Referencia",
          "s.Banco",
          "s.Estado",
          "s.Datos",
          "c.Empresa as clientName",
        );
    const abonos = await query().where("s.Estado", "PENDING");
    if (last)
      abonos.push(
        ...(await query()
          .where("s.Estado", "APPROVED")
          .where("s.FechaPago", ">=", first)
          .where("s.FechaPago", "<=", last)),
      );
    abonos.sort((left, right) => {
      const before = dateOnly(left.FechaPago);
      const after = dateOnly(right.FechaPago);
      return before === after ? left.Id - right.Id : before < after ? -1 : 1;
    });
    const lines = last
      ? await db("dmmarket_bank_statement_lines as l")
          .join("dmmarket_bank_statements as f", "f.Id", "l.IdStatement")
          .where("l.Fecha", ">=", shift(first, -MARGIN_DAYS))
          .where("l.Fecha", "<=", shift(last, MARGIN_DAYS))
          .orderBy("l.Fecha")
          .orderBy("l.Id")
          .select("l.Id", "l.Fecha", "l.Referencia", "l.Descripcion", "l.Monto", "f.Moneda")
      : [];
    const reconciled = reconcile(abonos, lines, coverage);
    const deposits = reconciled.unused.filter((line) => dateOnly(line.Fecha) >= first && dateOnly(line.Fecha) <= last);
    return { statements, coverage, reconciled, deposits };
  }

  const pending = (rows) => rows.filter((row) => row.approval === "PENDING");
  const bucket = (rows, result) => pending(rows).filter((row) => row.result === result);
  const oldest = (rows) => rows.reduce((value, row) => (!value || row.date < value ? row.date : value), null);

  function totals(rows) {
    const byCurrency = new Map();
    for (const row of rows)
      byCurrency.set(row.currency, (byCurrency.get(row.currency) || new Money(0)).plus(row.amount));
    return [...byCurrency].map(([currency, amount]) => ({ currency, amount: fixed(amount) }));
  }

  const matches = (row, filter) => {
    if (filter === "all") return true;
    if (filter === "decision") return row.approval === "PENDING" && row.result !== "UNCOVERED";
    if (filter === "unsupported") return row.approval === "APPROVED" && row.result === "UNVERIFIED";
    return row.approval === "PENDING" && row.result === filter.toUpperCase();
  };

  async function review(filters = {}) {
    const page = integer(filters.page, 1);
    const limit = integer(filters.limit, 30, 200);
    const filter = filters.result === undefined || filters.result === "" ? "decision" : filters.result;
    if (!RESULTS.includes(filter)) fail("Filtro de conciliación no válido.");
    const { statements, coverage, reconciled, deposits } = await state();
    const verified = bucket(reconciled.data, "VERIFIED");
    const unconfirmed = bucket(reconciled.data, "UNCONFIRMED");
    const unverified = bucket(reconciled.data, "UNVERIFIED");
    const uncovered = bucket(reconciled.data, "UNCOVERED");
    const selected = [...reconciled.data]
      .filter((row) => matches(row, filter))
      .sort((left, right) => (left.date === right.date ? 0 : left.date < right.date ? 1 : -1));
    return {
      coverage: [...coverage].map(([moneda, ranges]) => ({ moneda, ranges })),
      statements: statements
        .slice(-6)
        .reverse()
        .map((statement) => ({
          archivo: statement.Archivo,
          banco: statement.Banco,
          moneda: statement.Moneda,
          desde: dateOnly(statement.Desde),
          hasta: dateOnly(statement.Hasta),
        })),
      summary: {
        verified: verified.length,
        unconfirmed: unconfirmed.length,
        unverified: unverified.length,
        uncovered: uncovered.length,
        unsupported: reconciled.data.filter((row) => row.approval === "APPROVED" && row.result === "UNVERIFIED").length,
        oldest: { unconfirmed: oldest(unconfirmed), unverified: oldest(unverified) },
        verifiedTotals: totals(verified),
      },
      data: selected.slice((page - 1) * limit, page * limit),
      total: selected.length,
      page,
      limit,
      deposits: {
        count: deposits.length,
        data: deposits.slice(0, 30).map((line) => ({
          date: dateOnly(line.Fecha),
          reference: line.Referencia || null,
          description: line.Descripcion || null,
          amount: fixed(line.Monto),
          currency: line.Moneda,
        })),
      },
    };
  }

  async function outcomes() {
    const { reconciled } = await state();
    return new Map(reconciled.data.map((row) => [row.id, row]));
  }

  return { available, importStatement, review, outcomes };
}

module.exports = { createConciliation };
