const { requestSession } = require("../auth/resource-policy");
const { RECENT_AUTH_MONEY_MS } = require("../auth/http-security");
const { forbidden } = require("../auth/router");
const express = require("express");
const { createReceivablesService } = require("../receivables");
const {
  requireReceivables,
  requireReceivablesOperation,
  requireReceivablesReview,
  requireReceivablesReconcile,
} = require("../controllers/receivables-policy");
const { createPaymentApprovals, assertReferenceAvailable } = require("../payment-approvals");
const { createConciliation } = require("../conciliation");
const { assertWritableReceivables } = require("../receivables-storage");
const { appendEvent } = require("../auth/identity");
const { invoiceDetail } = require("../controllers/sales");

function options(input, keys) {
  if (
    Object.keys(input).some((key) => !keys.includes(key)) ||
    Object.values(input).some((value) => typeof value !== "string" || value.length > 128)
  )
    throw Object.assign(new Error("Filtro de cartera no válido."), { status: 400 });
  for (const key of ["page", "timelinePage"])
    if (input[key] !== undefined && (!/^\d+$/.test(input[key]) || Number(input[key]) < 1 || Number(input[key]) > 10000))
      throw Object.assign(new Error("Página no válida."), { status: 400 });
  if (input.documents !== undefined && !["all", "pending"].includes(input.documents))
    throw Object.assign(new Error("Filtro no válido."), { status: 400 });
  return input;
}

function clientId(value) {
  if (typeof value !== "string" || !/^[\p{L}\p{N}._-]{1,15}$/u.test(value))
    throw Object.assign(new Error("Cliente no válido."), { status: 400 });
  return value;
}

function batch(value) {
  if (!Array.isArray(value) || value.length === 0 || value.length > 200)
    throw Object.assign(new Error("Selecciona entre 1 y 200 abonos verificados."), { status: 400 });
  const ids = [...new Set(value)];
  if (ids.some((id) => typeof id !== "string" || !/^[a-f0-9-]{36}$/i.test(id)))
    throw Object.assign(new Error("La selección de abonos no es válida."), { status: 400 });
  return ids;
}

function statementName(value) {
  const text = typeof value === "string" ? value.replace(/[^\p{L}\p{N} ._()-]/gu, "").trim() : "";
  return (text || "extracto").slice(0, 180);
}

function createReceivablesRoutes({ sessions, security }) {
  const router = express.Router();
  const reviews = (transaction, access, actorId = null) =>
    createPaymentApprovals({
      db: transaction,
      actorId,
      service: createReceivablesService({
        db: transaction,
        actorId,
        personal: access.hasGlobal("personal"),
        referenceRate: access.hasGlobal("settings.rates.read"),
        canReadSale: () => true,
      }),
    });
  const handle = (work, keys) => async (req, res, next) => {
    try {
      res.json(
        await requestSession(sessions, req, { readOnly: true }, ({ transaction, access, user }) => {
          requireReceivables(access);
          const query = options(req.query, keys);
          if (keys.includes("sortBy") && !access.hasGlobal("amounts") && !query.sortBy) query.sortBy = "name";
          const service = createReceivablesService({
            db: transaction,
            personal: access.hasGlobal("personal"),
            referenceRate: access.hasGlobal("settings.rates.read"),
            canReadSale: () => true,
          });
          return work(service, req, query, transaction, access, user);
        }),
      );
    } catch (error) {
      next(error);
    }
  };
  const catalog =
    (work, write = false) =>
    async (req, res, next) => {
      try {
        if (write && !req.is("application/json")) throw Object.assign(new Error("Envía JSON."), { status: 415 });
        options(req.query, []);
        res.json(
          await sessions.withSession(req.sessionID, { readOnly: !write }, async ({ transaction, access, user }) => {
            if (
              !access.hasGlobal("settings.collections.read") ||
              (write && !access.hasGlobal("settings.collections.update"))
            )
              forbidden();
            const service = createReceivablesService({ db: transaction });
            const result = await work(service, req);
            if (write)
              await appendEvent(transaction, {
                actorId: user.id,
                action: "collections.updated",
                reason: JSON.stringify({ type: req.params.type, id: req.params.id ?? null }),
                occurredMs: Date.now(),
              });
            return result;
          }),
        );
      } catch (error) {
        if (
          (error.code === "ER_NO_SUCH_TABLE" && /dmmarket_(payment_methods|bank_settings)/.test(error.message)) ||
          (error.code === "ER_BAD_FIELD_ERROR" && /\bposition\b/.test(error.message))
        ) {
          error.status = 503;
          error.code = "CXC_CATALOGS_UNAVAILABLE";
          error.message =
            "Falta preparar los catálogos de cobranza. Aplica la migración pendiente de DMMarket y vuelve a intentar.";
        }
        next(error);
      }
    };
  router.get(
    "/receivables/status",
    handle(async (service, _req, _query, transaction) => {
      let writesAvailable = false;
      try {
        await assertWritableReceivables(transaction);
        writesAvailable = true;
      } catch (error) {
        if (error.status !== 503) throw error;
      }
      return { ...(await service.readiness()), writesAvailable };
    }, []),
  );
  router.get(
    "/receivables/banks",
    handle((service) => service.banks(), []),
  );
  router.get(
    "/receivables/methods",
    handle((service) => service.methods(), []),
  );
  router.get(
    "/receivables/catalogs/:type",
    catalog((service, req) => service.catalog(req.params.type)),
  );
  router.get(
    "/receivables",
    handle(
      (service, _req, query) => service.list(query),
      ["search", "ruta", "state", "due", "sortBy", "sortDir", "page", "limit"],
    ),
  );
  router.get(
    "/receivables/conciliation/runs",
    handle(
      (_service, _req, query, transaction) => createConciliation({ db: transaction }).runs(query),
      ["page", "limit"],
    ),
  );
  router.get(
    "/receivables/conciliation/runs/:id",
    handle((_service, req, _query, transaction) => createConciliation({ db: transaction }).run(req.params.id), []),
  );
  router.get(
    "/receivables/payments",
    handle(
      (_service, _req, query, transaction, access, user) => reviews(transaction, access, user.id).list(query),
      ["from", "to", "state", "search", "page", "limit"],
    ),
  );
  router.get(
    "/receivables/payments/:id",
    handle(
      (_service, req, _query, transaction, access, user) => reviews(transaction, access, user.id).detail(req.params.id),
      [],
    ),
  );
  router.get(
    "/receivables/:clientId",
    handle(
      (service, req, query) => service.detail(clientId(req.params.clientId), query),
      ["page", "timelinePage", "documents"],
    ),
  );
  router.get(
    "/receivables/:clientId/invoices/:invoiceId",
    handle(async (_service, req, _query, transaction, access) => {
      const id = clientId(req.params.clientId);
      const invoiceId = req.params.invoiceId;
      if (typeof invoiceId !== "string" || !invoiceId || invoiceId.length > 128)
        throw Object.assign(new Error("Factura no válida."), { status: 400 });
      const document = await transaction("cxc_documentos")
        .whereRaw("BINARY IdCliente = ?", [id])
        .whereRaw("BINARY IdFactura = ?", [invoiceId])
        .first("IdDocumento");
      if (!document) throw Object.assign(new Error("Factura no disponible en esta cuenta."), { status: 404 });
      const result = await invoiceDetail(transaction, access, { showNoe: "false", clientId: id }, invoiceId);
      return result;
    }, []),
  );
  router.use("/receivables", security.csrfProtection);
  router.post("/receivables/conciliation/approve", async (req, res, next) => {
    try {
      if (!req.is("application/json")) throw Object.assign(new Error("Envía JSON."), { status: 415 });
      res.json(
        await requestSession(sessions, req, { recent: RECENT_AUTH_MONEY_MS }, async ({ transaction, access, user }) => {
          requireReceivablesReconcile(access);
          requireReceivablesReview(access);
          await assertWritableReceivables(transaction);
          if (
            !req.body ||
            Array.isArray(req.body) ||
            Object.keys(req.body).some((key) => !["ids", "run"].includes(key))
          )
            throw Object.assign(new Error("La aprobación masiva no es válida."), { status: 400 });
          const ids = batch(req.body.ids);
          const conciliation = createConciliation({ db: transaction, actorId: user.id });
          const run = req.body.run === undefined || req.body.run === null ? null : Number(req.body.run);
          if (run === null || !Number.isSafeInteger(run) || run < 1)
            throw Object.assign(new Error("Indica la conciliación que respalda los abonos."), { status: 400 });
          const outcomes = await conciliation.outcomes(run);
          const approvals = reviews(transaction, access, user.id);
          const approved = [];
          const skipped = [];
          const failed = [];
          for (const id of ids) {
            const outcome = outcomes.get(id);
            if (!outcome) {
              skipped.push({ id, message: "El abono ya no está pendiente." });
              continue;
            }
            if (outcome.approval !== "PENDING") {
              skipped.push({ id, message: "El abono ya estaba decidido." });
              continue;
            }
            if (outcome.result !== "VERIFIED") {
              failed.push({ id, client: outcome.client.name, message: "El banco no respalda este abono." });
              continue;
            }
            try {
              const detail = await approvals.detail(id);
              if (!detail.proposal?.snapshot)
                throw new Error(detail.proposalError || "No se pudo calcular la aplicación del abono.");
              const { result } = await approvals.approve(id, { snapshot: detail.proposal.snapshot });
              const item = {
                id,
                currency: outcome.currency,
                applied: result?.applied || null,
                excess: result?.excess || null,
              };
              approved.push(item);
              if (run !== null)
                await conciliation.recordApproval(run, { ...item, lineId: outcome.evidence?.lineId || null });
              await appendEvent(transaction, {
                actorId: user.id,
                action: "receivables.approved",
                reason: id,
                occurredMs: Date.now(),
              });
            } catch (error) {
              failed.push({ id, client: outcome.client.name, message: error.message || "No se pudo aprobar." });
            }
          }
          return { approved, skipped, failed };
        }),
      );
    } catch (error) {
      next(error);
    }
  });
  router.post(
    "/receivables/conciliation/statements",
    express.raw({ type: "application/octet-stream", limit: "2mb" }),
    async (req, res, next) => {
      try {
        res.json(
          await requestSession(sessions, req, {}, async ({ transaction, access, user }) => {
            requireReceivablesReconcile(access);
            if (!req.is("application/octet-stream") || !Buffer.isBuffer(req.body) || req.body.length === 0)
              throw Object.assign(new Error("Envía el archivo del extracto."), { status: 415 });
            return createConciliation({ db: transaction, actorId: user.id }).importStatement(
              req.body,
              statementName(req.query.filename),
              req.query.run,
            );
          }),
        );
      } catch (error) {
        next(error);
      }
    },
  );
  router.post(
    "/receivables/catalogs/:type/reorder",
    catalog((service, req) => service.reorderCatalog(req.params.type, req.body?.ids), true),
  );
  router.post(
    "/receivables/catalogs/:type",
    catalog((service, req) => service.saveCatalog(req.params.type, null, req.body || {}), true),
  );
  router.put(
    "/receivables/catalogs/:type/:id",
    catalog((service, req) => service.saveCatalog(req.params.type, req.params.id, req.body || {}), true),
  );
  for (const [endpoint, audit] of [
    ["approve", "receivables.approved"],
    ["reject", "receivables.rejected"],
  ])
    router.post(`/receivables/payments/:id/${endpoint}`, async (req, res, next) => {
      try {
        if (!req.is("application/json")) throw Object.assign(new Error("Envía JSON."), { status: 415 });
        res.json(
          await requestSession(
            sessions,
            req,
            { recent: RECENT_AUTH_MONEY_MS },
            async ({ transaction, access, user }) => {
              requireReceivablesReview(access);
              await assertWritableReceivables(transaction);
              const body =
                endpoint === "approve"
                  ? { snapshot: req.body?.snapshot, run: req.body?.run }
                  : { reason: req.body?.reason };
              if (
                !req.body ||
                Array.isArray(req.body) ||
                Object.keys(req.body).some((key) => !Object.hasOwn(body, key)) ||
                Object.keys(req.query).length
              )
                throw Object.assign(new Error("Decisión del abono no válida."), { status: 400 });
              const run = endpoint === "approve" && req.body.run ? Number(req.body.run) : null;
              if (run !== null && (!Number.isSafeInteger(run) || run < 1))
                throw Object.assign(new Error("La conciliación indicada no es válida."), { status: 400 });
              if (run !== null) requireReceivablesReconcile(access);
              const conciliation = createConciliation({ db: transaction, actorId: user.id });
              const lineId =
                run !== null ? (await conciliation.outcomes(run)).get(req.params.id)?.evidence?.lineId : null;
              const result = await reviews(transaction, access, user.id)[endpoint](
                req.params.id,
                endpoint === "approve" ? { snapshot: body.snapshot } : { reason: body.reason },
              );
              if (run !== null) {
                const submission = await transaction("dmmarket_payment_submissions")
                  .where("OperacionId", req.params.id)
                  .first("MonedaPago");
                await conciliation.recordApproval(run, {
                  id: req.params.id,
                  currency: submission?.MonedaPago || null,
                  applied: result?.applied || null,
                  excess: result?.excess || null,
                  lineId,
                });
              }
              await appendEvent(transaction, {
                actorId: user.id,
                action: audit,
                reason: req.params.id,
                occurredMs: Date.now(),
              });
              return result;
            },
          ),
        );
      } catch (error) {
        next(error);
      }
    });
  router.post("/receivables/:clientId/payments", async (req, res, next) => {
    try {
      if (!req.is("application/json")) throw Object.assign(new Error("Envía JSON."), { status: 415 });
      res.json(
        await requestSession(sessions, req, {}, async ({ transaction, access, user }) => {
          requireReceivablesOperation(access, "payment");
          await assertWritableReceivables(transaction);
          const fields = [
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
          ];
          if (
            !req.body ||
            Array.isArray(req.body) ||
            Object.keys(req.body).some((key) => !fields.includes(key)) ||
            Object.keys(req.query).length
          )
            throw Object.assign(new Error("Abono no válido."), { status: 400 });
          const result = await reviews(transaction, access, user.id).register(clientId(req.params.clientId), req.body);
          await appendEvent(transaction, {
            actorId: user.id,
            action: "receivables.payment_registered",
            reason: result.submission.id,
            occurredMs: Date.now(),
          });
          return result;
        }),
      );
    } catch (error) {
      next(error);
    }
  });
  for (const [endpoint, commit] of [
    ["preview", false],
    ["operations", true],
  ])
    router.post(`/receivables/:clientId/${endpoint}`, async (req, res, next) => {
      try {
        if (!req.is("application/json")) throw Object.assign(new Error("Envía JSON."), { status: 415 });
        res.json(
          await requestSession(
            sessions,
            req,
            { recent: commit ? RECENT_AUTH_MONEY_MS : false },
            async ({ transaction, access, user }) => {
              const body = req.body;
              const type = body?.type;
              requireReceivablesOperation(access, type);
              if (commit && type === "payment")
                throw Object.assign(
                  new Error(
                    "Los abonos se registran para aprobación. Regístralo como abono pendiente y apruébalo después.",
                  ),
                  { status: 400 },
                );
              await assertWritableReceivables(transaction);
              const fields =
                type === "payment"
                  ? ["type", "amount", "currency", "date", "method", "reference", "bank", "notes", "rate"]
                  : ["type", "id", "reason"];
              if (commit) fields.push("requestId", "snapshot");
              if (
                !body ||
                Array.isArray(body) ||
                Object.keys(body).some((key) => !fields.includes(key)) ||
                Object.keys(req.query).length
              )
                throw Object.assign(new Error("Operación no válida."), { status: 400 });
              const service = createReceivablesService({
                db: transaction,
                actorId: user.id,
                personal: access.hasGlobal("personal"),
                referenceRate: access.hasGlobal("settings.rates.read"),
                onOperation: async (connection, result) => {
                  await appendEvent(connection, {
                    actorId: user.id,
                    action: `receivables.${type}`,
                    reason: result.operationId,
                    occurredMs: Date.now(),
                  });
                },
              });
              const id = clientId(req.params.clientId);
              if (type === "payment") await assertReferenceAvailable(transaction, body.reference);
              return commit ? service.execute(id, body) : service.preview(id, body);
            },
          ),
        );
      } catch (error) {
        next(error);
      }
    });
  return router;
}

module.exports = { createReceivablesRoutes };
