const { createHash } = require("node:crypto");
const { Money, fail, fixed } = require("./utils/receivables-money");
const { createReceivablesService, input, localDate, timestamp, dateOnly } = require("./receivables");
const { createConciliation } = require("./conciliation");

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const SNAPSHOT = /^[a-f0-9]{64}$/;
const FIELDS = Object.freeze([
  "type",
  "amount",
  "currency",
  "date",
  "method",
  "reference",
  "bank",
  "notes",
  "rate",
  "requestId",
  "correctsId",
]);
const STATE = Object.freeze({
  pending: "PENDING",
  approved: "APPROVED",
  rejected: "REJECTED",
});

const hash = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const referenceKey = (value) =>
  String(value ?? "")
    .trim()
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, "")
    .replace(/^0+(?=[0-9A-Z])/, "");

async function referenceInUse(connection, reference, locking = false) {
  const key = referenceKey(reference);
  if (!key) return null;
  const pendingQuery = connection("dmmarket_payment_submissions")
    .select("OperacionId", "Estado", "Referencia")
    .where("Estado", STATE.pending)
    .whereNotNull("Referencia");
  const pending = await (locking ? pendingQuery.forUpdate() : pendingQuery);
  const pendingMatch = pending.find((row) => referenceKey(row.Referencia) === key);
  if (pendingMatch) return { id: pendingMatch.OperacionId, state: pendingMatch.Estado };
  const movementQuery = connection("cxc_movimientos as m")
    .leftJoin("cxc_operaciones as v", function () {
      this.on("v.Referencia", "m.IdMov").andOnVal("v.Tipo", "ANULACION");
    })
    .leftJoin("dmmarket_payment_submissions as s", "s.MovimientoId", "m.IdMov")
    .whereNull("v.IdOperacion")
    .whereNotNull("m.Referencia")
    .select("m.IdMov", "m.Referencia", "s.OperacionId", "s.Estado");
  const movements = await (locking ? movementQuery.forUpdate() : movementQuery);
  const movementMatch = movements.find((row) => referenceKey(row.Referencia) === key);
  if (!movementMatch) return null;
  return { id: movementMatch.OperacionId || null, state: movementMatch.Estado || null };
}

async function assertReferenceAvailable(connection, reference, locking = false) {
  const existing = await referenceInUse(connection, reference, locking);
  if (existing)
    throw Object.assign(new Error("Esa referencia ya está registrada en otro abono."), {
      status: 409,
      code: "CXC_REFERENCE_IN_USE",
      reference: existing,
    });
}

async function lockReference(connection, reference) {
  const key = referenceKey(reference);
  if (!key) return;
  const lockKey = hash(`reference|${key}`);
  await connection.raw(
    "INSERT INTO dmmarket_receivables_locks (ClientKey) VALUES (?) ON DUPLICATE KEY UPDATE ClientKey = VALUES(ClientKey)",
    [lockKey],
  );
  await connection("dmmarket_receivables_locks").where("ClientKey", lockKey).forUpdate().first();
}
const missingTable = (error) => ["ER_NO_SUCH_TABLE", "ER_BAD_FIELD_ERROR"].includes(error.code);
const parseJson = (value) => (typeof value === "string" ? JSON.parse(value) : value);
const stamp = (value) =>
  value instanceof Date
    ? timestamp(value)
    : String(value || "")
        .slice(0, 19)
        .replace("T", " ");
const rate = (value) => new Money(value).toFixed(6);

function integer(value, fallback, max = 1000000) {
  if (value === undefined || value === null) return fallback;
  if (!/^\d+$/.test(String(value))) fail("Número de página no válido.");
  const result = Number(value);
  if (!Number.isSafeInteger(result) || result < 1 || result > max) fail("Número de página no válido.");
  return result;
}

function text(value, max, message = "El texto es demasiado largo.", required = false) {
  if (value !== undefined && typeof value !== "string") fail("El texto enviado no es válido.");
  const result = (value || "").trim();
  if (result.length > max || (required && !result)) fail(message);
  return result;
}

function dateInput(value, fallback) {
  if (value === undefined || value === null || value === "") return fallback;
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    !Number.isFinite(Date.parse(`${value}T00:00:00Z`))
  )
    fail("Indica una fecha válida.");
  return value;
}

function nextDay(date) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + 1);
  return value.toISOString().slice(0, 10);
}

function createPaymentApprovals({
  db,
  now = () => new Date(),
  service = createReceivablesService({ db, now }),
  actorId = null,
}) {
  async function available() {
    if (await db.schema.hasTable("dmmarket_payment_submissions")) return;
    throw Object.assign(
      new Error(
        "Falta preparar la aprobación de abonos. Aplica la migración pendiente de DMMarket y vuelve a intentar.",
      ),
      { status: 503, code: "CXC_APPROVALS_UNAVAILABLE" },
    );
  }

  function submissions(connection) {
    return connection("dmmarket_payment_submissions as s")
      .leftJoin("clientes as c", "c.IdCliente", "s.IdCliente")
      .leftJoin("dmmarket_payment_submissions as o", "o.Id", "s.CorrigeA")
      .leftJoin("dmmarket_payment_submissions as n", "n.CorrigeA", "s.Id")
      .leftJoin("dmmarket_bank_statement_claims as bc", "bc.OperacionId", "s.OperacionId")
      .leftJoin("dmmarket_bank_statement_lines as bl", "bl.Id", "bc.IdLine")
      .leftJoin("dmmarket_bank_statements as bs", "bs.Id", "bl.IdStatement")
      .select(
        "s.*",
        "c.Empresa as clientName",
        "o.OperacionId as correctsId",
        "o.IdCliente as correctsClient",
        "n.OperacionId as correctedById",
        "bc.IdLine as backingLineId",
        "bc.IdRun as backingRunId",
        "bs.Banco as backingBank",
        "bs.Moneda as backingCurrency",
        "bl.Fecha as backingDate",
        "bl.Referencia as backingReference",
        "bl.Descripcion as backingDescription",
        "bl.Monto as backingAmount",
      );
  }

  function view(row) {
    const data = row.Datos ? parseJson(row.Datos) : {};
    return {
      id: row.OperacionId,
      state: row.Estado,
      client: { id: row.IdCliente, name: row.clientName || row.IdCliente },
      paymentDate: dateOnly(row.FechaPago),
      registeredAt: stamp(row.FechaRegistro),
      method: row.FormaPago,
      methodName: data.methodName || row.FormaPago,
      bank: row.Banco || null,
      reference: row.Referencia || null,
      notes: row.Observaciones || null,
      amount: fixed(row.MontoPago),
      currency: row.MonedaPago,
      rate: rate(row.TasaCambio),
      rateSource: row.TasaOrigen || null,
      base: fixed(row.MontoBase),
      decidedAt: row.FechaDecision ? stamp(row.FechaDecision) : null,
      rejectionReason: row.MotivoRechazo || null,
      movementId: row.MovimientoId || null,
      corrects: row.correctsId ? { id: row.correctsId, client: row.correctsClient } : null,
      correctedBy: row.correctedById ? { id: row.correctedById } : null,
      backing: row.backingLineId
        ? {
            runId: row.backingRunId ?? null,
            bank: row.backingBank || null,
            currency: row.backingCurrency || null,
            date: dateOnly(row.backingDate),
            reference: row.backingReference || null,
            description: row.backingDescription || null,
            amount: row.backingAmount != null ? fixed(row.backingAmount) : null,
          }
        : null,
    };
  }

  function proposal(source) {
    const data = source?.Datos ? parseJson(source.Datos) : source || {};
    return {
      applications: data.applications || [],
      applied: data.applied || "0.0000",
      excess: data.excess || "0.0000",
      balanceAfter: data.balanceAfter || null,
      base: data.base || null,
      amount: data.amount,
      currency: data.currency,
      rate: data.rate,
      rateSource: data.rateSource || null,
      snapshot: data.snapshot || null,
    };
  }

  function payment(row) {
    return {
      type: "payment",
      amount: fixed(row.MontoPago),
      currency: row.MonedaPago,
      date: dateOnly(row.FechaPago),
      method: row.FormaPago,
      reference: row.Referencia || "",
      bank: row.Banco || "",
      notes: row.Observaciones || "",
      ...(row.MonedaPago === "BsS" ? { rate: rate(row.TasaCambio) } : {}),
    };
  }

  async function load(connection, id) {
    const row = await submissions(connection).where("s.OperacionId", id).first();
    return row ? view(row) : null;
  }

  async function register(clientId, body) {
    await available();
    if (!body || typeof body !== "object" || Array.isArray(body)) fail("La solicitud del abono no es válida.");
    if (Object.keys(body).some((key) => !FIELDS.includes(key))) fail("La solicitud del abono no es válida.");
    if (typeof body.requestId !== "string" || !UUID.test(body.requestId))
      fail("La solicitud requiere un identificador válido.");
    const correctsId =
      body.correctsId === undefined || body.correctsId === null || body.correctsId === "" ? null : body.correctsId;
    if (correctsId !== null && (typeof correctsId !== "string" || !UUID.test(correctsId)))
      fail("El abono que quieres corregir no es válido.");
    const payload = input(body, localDate(now()));
    if (payload.type !== "payment") fail("Solo los abonos se registran para aprobación.");
    const preview = await service.preview(clientId, payload);
    const methods = await service.catalog("methods").catch(() => []);
    const methodName = methods.find((row) => row.id === payload.method)?.name || payload.method;
    const fingerprint = hash({ clientId, payload, correctsId });
    const registeredAt = timestamp(now());
    return db.transaction(async (connection) => {
      const previous = await connection("dmmarket_payment_submissions").where("OperacionId", body.requestId).first();
      if (previous) {
        if (previous.Huella !== fingerprint) fail("Este identificador ya corresponde a otro abono.", 409);
        return {
          submission: await load(connection, previous.OperacionId),
          proposal: proposal(previous),
        };
      }
      let target = null;
      if (correctsId) {
        target = await connection("dmmarket_payment_submissions").where("OperacionId", correctsId).forUpdate().first();
        if (!target) fail("El abono que quieres corregir no existe.", 404);
        if (target.Estado !== STATE.rejected) fail("Solo puedes corregir un abono rechazado.", 409);
        if (await connection("dmmarket_payment_submissions").where("CorrigeA", target.Id).first())
          fail("Ese abono ya tiene una corrección registrada.", 409);
      }
      await lockReference(connection, payload.reference);
      await assertReferenceAvailable(connection, payload.reference, true);
      try {
        await connection("dmmarket_payment_submissions").insert({
          OperacionId: body.requestId,
          IdCliente: clientId,
          Estado: STATE.pending,
          FechaPago: payload.date,
          MonedaPago: payload.currency,
          TasaCambio: preview.rate,
          TasaOrigen: preview.rateSource || null,
          MontoPago: preview.amount,
          MontoBase: preview.base,
          FormaPago: payload.method,
          Referencia: payload.reference || null,
          Banco: payload.bank || null,
          Observaciones: payload.notes || null,
          Huella: fingerprint,
          Datos: JSON.stringify({ ...preview, methodName, correctsId }),
          RegistradoPor: actorId,
          FechaRegistro: registeredAt,
          CorrigeA: target ? target.Id : null,
        });
      } catch (error) {
        if (error.code === "ER_DUP_ENTRY") fail("Ese abono ya tiene una corrección registrada.", 409);
        throw error;
      }
      try {
        await createConciliation({ db: connection, actorId, now }).claimBacking({
          operacionId: body.requestId,
          currency: preview.currency,
          amount: preview.amount,
          reference: payload.reference,
          date: payload.date,
          method: payload.method,
        });
      } catch (error) {
        if (!missingTable(error)) throw error;
      }
      return {
        submission: await load(connection, body.requestId),
        proposal: proposal(preview),
      };
    });
  }

  async function list(filters = {}) {
    await available();
    const today = localDate(now());
    const state = filters.state || "pending";
    if (state !== "all" && !Object.hasOwn(STATE, state)) fail("Estado de abono no válido.");
    const from = dateInput(filters.from, "1000-01-01");
    const to = dateInput(filters.to, today);
    if (from > to) fail("El rango de fechas no es válido.");
    const page = integer(filters.page, 1);
    const limit = integer(filters.limit, 30, 100);
    const search = text(filters.search, 100);
    const start = `${from} 00:00:00`;
    const end = `${nextDay(to)} 00:00:00`;
    const scope = () => {
      const query = submissions(db);
      if (state !== "all") query.where("s.Estado", STATE[state]);
      query.where("s.FechaRegistro", ">=", start).where("s.FechaRegistro", "<", end);
      if (search)
        query.where(function () {
          this.where("c.Empresa", "like", `%${search}%`)
            .orWhere("s.IdCliente", "like", `%${search}%`)
            .orWhere("s.Referencia", "like", `%${search}%`);
        });
      return query;
    };
    const direction = state === "pending" ? "asc" : "desc";
    const count = await db.from(scope().as("scope")).count("* as count").first();
    const rows = await scope()
      .orderBy("s.FechaRegistro", direction)
      .orderBy("s.Id", direction)
      .limit(limit)
      .offset((page - 1) * limit);
    const [pendingRow, decided] = await Promise.all([
      db("dmmarket_payment_submissions")
        .where("Estado", STATE.pending)
        .count("* as count")
        .sum("MontoBase as base")
        .first(),
      db("dmmarket_payment_submissions")
        .whereIn("Estado", [STATE.approved, STATE.rejected])
        .where("FechaDecision", ">=", start)
        .where("FechaDecision", "<", end)
        .select("Estado")
        .count("* as count")
        .groupBy("Estado"),
    ]);
    const decidedCount = (value) => Number(decided.find((row) => row.Estado === value)?.count || 0);
    return {
      today,
      from,
      to,
      data: rows.map(view),
      total: Number(count.count),
      page,
      limit,
      summary: {
        pending: Number(pendingRow.count || 0),
        pendingBase: fixed(pendingRow.base || 0),
        approved: decidedCount(STATE.approved),
        rejected: decidedCount(STATE.rejected),
      },
    };
  }

  async function detail(id) {
    await available();
    const row = await submissions(db).where("s.OperacionId", id).first();
    if (!row) fail("El abono no existe.", 404);
    const submission = view(row);
    if (row.Estado !== STATE.pending)
      return {
        submission,
        proposal: proposal(row),
        live: false,
        proposalError: null,
      };
    try {
      const preview = await service.preview(row.IdCliente, payment(row));
      return {
        submission,
        proposal: proposal(preview),
        live: true,
        proposalError: null,
      };
    } catch (error) {
      if (!error.status || error.status >= 500) throw error;
      return {
        submission,
        proposal: proposal(row),
        live: false,
        proposalError: error.message,
      };
    }
  }

  async function approve(id, body) {
    await available();
    if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some((key) => key !== "snapshot"))
      fail("La aprobación del abono no es válida.");
    if (typeof body.snapshot !== "string" || !SNAPSHOT.test(body.snapshot)) fail("Revisa el abono antes de aprobarlo.");
    return db.transaction(async (connection) => {
      const row = await connection("dmmarket_payment_submissions").where("OperacionId", id).forUpdate().first();
      if (!row) fail("El abono no existe.", 404);
      if (row.Estado === STATE.rejected) fail("Este abono fue rechazado y no puede aprobarse.", 409);
      if (row.Estado === STATE.approved) {
        const previous = await connection("cxc_operaciones").where("IdOperacion", row.OperacionId).forUpdate().first();
        return {
          submission: await load(connection, id),
          result: previous ? parseJson(previous.Datos) : null,
        };
      }
      const result = await service.executeInTransaction(connection, row.IdCliente, {
        ...payment(row),
        snapshot: body.snapshot,
        requestId: row.OperacionId,
      });
      await connection("dmmarket_payment_submissions")
        .where("Id", row.Id)
        .update({
          Estado: STATE.approved,
          MovimientoId: result.movementId,
          DecididoPor: actorId,
          FechaDecision: timestamp(now()),
        });
      const claim = await connection("dmmarket_bank_statement_claims")
        .where("OperacionId", row.OperacionId)
        .first()
        .catch((error) => {
          if (missingTable(error)) return null;
          throw error;
        });
      if (claim?.IdRun)
        await createConciliation({ db: connection, actorId, now }).recordApproval(claim.IdRun, {
          id: row.OperacionId,
          currency: row.MonedaPago,
          applied: result?.applied || null,
          excess: result?.excess || null,
        });
      return { submission: await load(connection, id), result };
    });
  }

  async function reject(id, body) {
    await available();
    if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some((key) => key !== "reason"))
      fail("El rechazo del abono no es válido.");
    const reason = text(body.reason, 250, "Indica el motivo del rechazo.", true);
    return db.transaction(async (connection) => {
      const row = await connection("dmmarket_payment_submissions").where("OperacionId", id).forUpdate().first();
      if (!row) fail("El abono no existe.", 404);
      if (row.Estado !== STATE.pending)
        fail(row.Estado === STATE.approved ? "Este abono ya fue aprobado." : "Este abono ya fue rechazado.", 409);
      await connection("dmmarket_payment_submissions")
        .where("Id", row.Id)
        .update({
          Estado: STATE.rejected,
          MotivoRechazo: reason,
          DecididoPor: actorId,
          FechaDecision: timestamp(now()),
        });
      await connection("dmmarket_bank_statement_claims")
        .where("OperacionId", row.OperacionId)
        .del()
        .catch((error) => {
          if (!missingTable(error)) throw error;
        });
      return { submission: await load(connection, id) };
    });
  }

  return { register, list, detail, approve, reject, available };
}

module.exports = { createPaymentApprovals, assertReferenceAvailable, STATE };
