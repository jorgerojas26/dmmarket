const { createHash } = require("node:crypto");
const { dateOnly, timestamp } = require("./receivables");
const { fail, fixed } = require("./utils/receivables-money");
const { read: readStatement } = require("./bank-statements");

const CASH_METHODS = ["EFECTIVO", "TARJETA", "OTRO"];
const MARGIN_DAYS = 7;
const TABLES = [
  "dmmarket_bank_statements",
  "dmmarket_bank_statement_lines",
  "dmmarket_conciliation_runs",
  "dmmarket_conciliation_approvals",
];

function integer(value, fallback, max = 1000000) {
  if (value === undefined || value === null || value === "") return fallback;
  if (!/^\d+$/.test(String(value))) fail("Número de registro o página no válido.");
  const result = Number(value);
  if (!Number.isSafeInteger(result) || result < 1 || result > max) fail("Número de registro o página no válido.");
  return result;
}

function shift(date, days) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

const stamp = (value) =>
  value instanceof Date
    ? timestamp(value)
    : String(value || "")
        .slice(0, 19)
        .replace("T", " ");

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
    const tables = await Promise.all(TABLES.map((table) => db.schema.hasTable(table)));
    if (tables.every(Boolean) && (await db.schema.hasColumn("dmmarket_bank_statements", "IdRun"))) return;
    throw Object.assign(new Error("La conciliación bancaria todavía no está preparada en esta base de datos."), {
      status: 503,
      code: "CXC_SCHEMA_UNAVAILABLE",
    });
  }

  const stampNow = () => timestamp(now()).slice(0, 19);
  const abonosQuery = () =>
    db("dmmarket_payment_submissions as s")
      .leftJoin("clientes as c", "c.IdCliente", "s.IdCliente")
      .whereNotIn("s.FormaPago", CASH_METHODS)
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

  async function linesOf(statementIds, from, to) {
    if (!statementIds.length) return [];
    return db("dmmarket_bank_statement_lines as l")
      .join("dmmarket_bank_statements as f", "f.Id", "l.IdStatement")
      .whereIn("l.IdStatement", statementIds)
      .where("l.Fecha", ">=", shift(from, -MARGIN_DAYS))
      .where("l.Fecha", "<=", shift(to, MARGIN_DAYS))
      .orderBy("l.Fecha")
      .orderBy("l.Id")
      .select("l.Id", "l.Fecha", "l.Referencia", "l.Descripcion", "l.Monto", "f.Moneda");
  }

  async function importStatement(buffer, filename, runId = null) {
    await available();
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) fail("Envía el archivo del extracto.");
    const run = runId ? integer(runId, null, 2147483647) : null;
    const huella = createHash("sha256").update(buffer).digest("hex");
    const stored = await db("dmmarket_bank_statements").where("Huella", huella).first();
    if (stored) {
      if (run) await db("dmmarket_conciliation_runs").where("Id", run).increment("Duplicados", 1);
      return {
        archivo: stored.Archivo,
        estado: "duplicado",
        banco: stored.Banco,
        moneda: stored.Moneda,
        desde: dateOnly(stored.Desde),
        hasta: dateOnly(stored.Hasta),
        run: run || stored.IdRun || null,
      };
    }
    let parsed;
    try {
      parsed = readStatement(buffer);
    } catch (error) {
      return { archivo: filename, estado: "invalido", mensaje: error.message, run };
    }
    try {
      return await db.transaction(async (connection) => {
        let id = run;
        if (id) {
          const row = await connection("dmmarket_conciliation_runs").where("Id", id).first();
          if (!row) fail("La conciliación no existe.", 404);
        } else {
          [id] = await connection("dmmarket_conciliation_runs").insert({
            ActorId: typeof actorId === "string" ? actorId : null,
            FechaRegistro: stampNow(),
          });
        }
        const [statementId] = await connection("dmmarket_bank_statements").insert({
          Archivo: filename,
          Huella: huella,
          Banco: parsed.banco,
          Moneda: parsed.moneda,
          Desde: parsed.desde,
          Hasta: parsed.hasta,
          IdRun: id,
          ImportadoPor: typeof actorId === "string" ? actorId : null,
          FechaRegistro: stampNow(),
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
          await connection("dmmarket_bank_statement_lines").insert(
            fresh.map((line) => ({ ...line, IdStatement: statementId })),
          );
        await connection("dmmarket_conciliation_runs")
          .where("Id", id)
          .update({
            Archivos: connection.raw("Archivos + 1"),
            Lineas: connection.raw("Lineas + ?", [fresh.length]),
            Desde: connection.raw("LEAST(COALESCE(Desde, ?), ?)", [parsed.desde, parsed.desde]),
            Hasta: connection.raw("GREATEST(COALESCE(Hasta, ?), ?)", [parsed.hasta, parsed.hasta]),
          });
        return {
          archivo: filename,
          estado: "importado",
          banco: parsed.banco,
          moneda: parsed.moneda,
          desde: parsed.desde,
          hasta: parsed.hasta,
          lineas: fresh.length,
          repetidas: parsed.lines.length - fresh.length,
          run: id,
        };
      });
    } catch (error) {
      if (error.code !== "ER_DUP_ENTRY") throw error;
      return { archivo: filename, estado: "duplicado", run };
    }
  }

  async function runs(filters = {}) {
    await available();
    const page = integer(filters.page, 1);
    const limit = integer(filters.limit, 20, 100);
    const count = await db("dmmarket_conciliation_runs").count("* as count").first();
    const rows = await db("dmmarket_conciliation_runs")
      .orderBy("Id", "desc")
      .limit(limit)
      .offset((page - 1) * limit);
    const ids = rows.map((row) => row.Id);
    const approved = ids.length
      ? await db("dmmarket_conciliation_approvals")
          .whereIn("IdRun", ids)
          .groupBy("IdRun")
          .select("IdRun")
          .count("* as total")
          .sum("Aplicado as applied")
      : [];
    return {
      data: rows.map((row) => {
        const resumen = row.Resumen ? JSON.parse(row.Resumen) : null;
        const count = approved.find((item) => Number(item.IdRun) === row.Id);
        return {
          id: row.Id,
          date: stamp(row.FechaRegistro),
          files: row.Archivos,
          duplicates: row.Duplicados,
          lines: row.Lineas,
          from: row.Desde ? dateOnly(row.Desde) : null,
          to: row.Hasta ? dateOnly(row.Hasta) : null,
          verified: resumen ? resumen.verified : null,
          exceptions: resumen ? resumen.unconfirmed + resumen.unverified : null,
          approved: Number(count?.total || 0),
          applied: count?.applied ? fixed(count.applied) : null,
        };
      }),
      total: Number(count.count),
      page,
      limit,
    };
  }

  async function run(id) {
    await available();
    const value = integer(id, null, 2147483647);
    const row = await db("dmmarket_conciliation_runs").where("Id", value).first();
    if (!row) fail("La conciliación no existe.", 404);
    const statements = await db("dmmarket_bank_statements")
      .where("IdRun", value)
      .orderBy("Id")
      .select("Id", "Archivo", "Banco", "Moneda", "Desde", "Hasta");
    const from = row.Desde ? dateOnly(row.Desde) : null;
    const to = row.Hasta ? dateOnly(row.Hasta) : null;
    const abonos = from
      ? await abonosQuery()
          .whereIn("s.Estado", ["PENDING", "APPROVED"])
          .where("s.FechaPago", ">=", from)
          .where("s.FechaPago", "<=", to)
          .orderBy("s.FechaPago")
          .orderBy("s.Id")
      : [];
    const lines = from
      ? await linesOf(
          statements.map((statement) => statement.Id),
          from,
          to,
        )
      : [];
    const reconciled = reconcile(abonos, lines, coverageOf(statements));
    const verified = reconciled.data.filter((item) => item.result === "VERIFIED");
    const summary = {
      verified: verified.length,
      unconfirmed: reconciled.data.filter((item) => item.result === "UNCONFIRMED").length,
      unverified: reconciled.data.filter((item) => item.result === "UNVERIFIED").length,
      uncovered: reconciled.data.filter((item) => item.result === "UNCOVERED").length,
      deposits: reconciled.unused.length,
    };
    if (!row.Resumen)
      await db("dmmarket_conciliation_runs")
        .where("Id", value)
        .update({ Resumen: JSON.stringify(summary) });
    const approvals = await db("dmmarket_conciliation_approvals as a")
      .leftJoin("dmmarket_payment_submissions as s", "s.OperacionId", "a.OperacionId")
      .leftJoin("clientes as c", "c.IdCliente", "s.IdCliente")
      .where("a.IdRun", value)
      .orderBy("a.Id")
      .select(
        "a.OperacionId as id",
        "a.Moneda as currency",
        "a.Aplicado as applied",
        "a.Excedente as excess",
        "a.FechaRegistro as date",
        "s.MontoPago as amount",
        "c.Empresa as clientName",
      );
    return {
      run: {
        id: row.Id,
        date: stamp(row.FechaRegistro),
        files: row.Archivos,
        duplicates: row.Duplicados,
        lines: row.Lineas,
        from,
        to,
      },
      statements: statements.map((statement) => ({
        id: statement.Id,
        file: statement.Archivo,
        bank: statement.Banco,
        currency: statement.Moneda,
        from: dateOnly(statement.Desde),
        to: dateOnly(statement.Hasta),
      })),
      summary,
      verified,
      exceptions: reconciled.data
        .filter((item) => item.result === "UNCONFIRMED" || item.result === "UNVERIFIED")
        .slice(0, 50),
      deposits: {
        count: reconciled.unused.length,
        data: reconciled.unused.slice(0, 20).map((line) => ({
          date: dateOnly(line.Fecha),
          reference: line.Referencia || null,
          description: line.Descripcion || null,
          amount: fixed(line.Monto),
          currency: line.Moneda,
        })),
      },
      approvals: approvals.map((item) => ({
        ...item,
        date: stamp(item.date),
        applied: item.applied ? fixed(item.applied) : null,
        excess: item.excess ? fixed(item.excess) : null,
        amount: item.amount ? fixed(item.amount) : null,
      })),
    };
  }

  async function outcomes() {
    await available();
    const statements = await db("dmmarket_bank_statements").select("Moneda", "Desde", "Hasta", "Id");
    const coverage = coverageOf(statements);
    const periods = [...coverage.values()].flat();
    const starts = periods.map((range) => range.from).sort();
    const ends = periods.map((range) => range.to).sort();
    const first = starts[0] || null;
    const last = ends.length ? ends[ends.length - 1] : null;
    const abonos = await abonosQuery().where("s.Estado", "PENDING");
    if (last)
      abonos.push(
        ...(await abonosQuery()
          .where("s.Estado", "APPROVED")
          .where("s.FechaPago", ">=", first)
          .where("s.FechaPago", "<=", last)),
      );
    const lines = last
      ? await linesOf(
          statements.map((statement) => statement.Id),
          first,
          last,
        )
      : [];
    const reconciled = reconcile(abonos, lines, coverage);
    return new Map(reconciled.data.map((item) => [item.id, item]));
  }

  async function recordApproval(runId, item) {
    await db("dmmarket_conciliation_approvals").insert({
      IdRun: integer(runId, null, 2147483647),
      OperacionId: item.id,
      Moneda: item.currency || null,
      Aplicado: item.applied || null,
      Excedente: item.excess || null,
      ActorId: typeof actorId === "string" ? actorId : null,
      FechaRegistro: stampNow(),
    });
  }

  return { available, importStatement, runs, run, outcomes, recordApproval };
}

module.exports = { createConciliation };
