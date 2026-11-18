const express = require("express");
const { createReceivablesService } = require("../receivables");
const { createPaymentApprovals } = require("../payment-approvals");

function createReceivablesRouter(service, approvals = createPaymentApprovals({ db: require("../database") })) {
  const router = express.Router();
  router.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  const handler = (action) => async (req, res) => {
    try {
      res.json(await action(req));
    } catch (error) {
      if (
        (error.code === "ER_NO_SUCH_TABLE" && /dmmarket_(payment_methods|bank_settings)/.test(error.message)) ||
        (error.code === "ER_BAD_FIELD_ERROR" && /\bposition\b/.test(error.message))
      ) {
        return res.status(503).json({
          error: {
            code: "CXC_CATALOGS_UNAVAILABLE",
            message:
              "Falta preparar los catálogos de cobranza. Aplica la migración pendiente de DMMarket y vuelve a intentar.",
          },
        });
      }
      if (!error.status) console.error("Cuentas por cobrar:", error.message);
      res.status(error.status || 500).json({
        error: {
          ...(["CXC_SCHEMA_UNAVAILABLE", "CXC_APPROVALS_UNAVAILABLE"].includes(error.code) ? { code: error.code } : {}),
          message: error.status
            ? error.message
            : "No se pudo consultar o actualizar la cartera. Revisa la conexión y la migración de cuentas por cobrar.",
        },
      });
    }
  };
  router.get(
    "/status",
    handler(() => service.readiness()),
  );
  router.get(
    "/",
    handler((req) => service.list(req.query)),
  );
  router.get(
    "/banks",
    handler(() => service.banks()),
  );
  router.get(
    "/methods",
    handler(() => service.methods()),
  );
  router.get(
    "/catalogs/:type",
    handler((req) => service.catalog(req.params.type)),
  );
  router.get(
    "/payments",
    handler((req) => approvals.list(req.query)),
  );
  router.get(
    "/payments/:id",
    handler((req) => approvals.detail(req.params.id)),
  );
  router.get(
    "/:clientId",
    handler((req) => service.detail(req.params.clientId, req.query)),
  );
  router.use((req, res, next) => {
    if (!req.is("application/json"))
      return res.status(415).json({ error: { message: "Envía la operación como JSON." } });
    if (req.get("Sec-Fetch-Site") === "cross-site")
      return res.status(403).json({ error: { message: "La operación debe iniciarse desde DMMarket." } });
    next();
  });
  router.post(
    "/catalogs/:type/reorder",
    handler((req) => service.reorderCatalog(req.params.type, req.body?.ids)),
  );
  router.post(
    "/catalogs/:type",
    handler((req) => service.saveCatalog(req.params.type, null, req.body || {})),
  );
  router.put(
    "/catalogs/:type/:id",
    handler((req) => service.saveCatalog(req.params.type, req.params.id, req.body || {})),
  );
  router.post(
    "/:clientId/preview",
    handler((req) => service.preview(req.params.clientId, req.body || {})),
  );
  router.post(
    "/payments/:id/approve",
    handler((req) => approvals.approve(req.params.id, req.body || {})),
  );
  router.post(
    "/payments/:id/reject",
    handler((req) => approvals.reject(req.params.id, req.body || {})),
  );
  router.post(
    "/:clientId/payments",
    handler((req) => approvals.register(req.params.clientId, req.body || {})),
  );
  router.post(
    "/:clientId/operations",
    handler((req) => {
      if (req.body?.type === "payment")
        throw Object.assign(
          new Error("Los abonos se registran para aprobación. Regístralo como abono pendiente y apruébalo después."),
          { status: 400 },
        );
      return service.execute(req.params.clientId, req.body || {});
    }),
  );
  return router;
}

const service = createReceivablesService({ db: require("../database") });
module.exports = createReceivablesRouter(service, createPaymentApprovals({ db: require("../database"), service }));
module.exports.createReceivablesRouter = createReceivablesRouter;
