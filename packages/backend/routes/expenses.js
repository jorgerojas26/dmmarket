const express = require("express");
const { requestSession } = require("../auth/resource-policy");
const { RECENT_AUTH_MONEY_MS } = require("../auth/http-security");
const { features } = require("../features");
const controller = require("../controllers/expenses");

function createExpenseRoutes({ sessions, security }) {
  const router = express.Router();
  router.use("/expenses", (_req, res, next) => {
    if (features().expenses) return next();
    res.status(404).json({ error: { code: "EXPENSES_DISABLED", message: "El módulo de gastos no está habilitado." } });
  });
  const reply = (work) => async (req, res, next) => {
    try {
      await work(req, res);
    } catch (error) {
      if (error.expose === true && Number.isInteger(error.status))
        return res.status(error.status).json({ error: { message: error.message } });
      next(error);
    }
  };
  const noQuery = (req) => {
    if (Object.keys(req.query).length)
      throw Object.assign(new Error("La consulta no es válida."), { status: 400, expose: true });
  };
  const json = (req) => {
    if (!req.is("application/json")) throw Object.assign(new Error("Envía JSON."), { status: 415 });
  };
  const read = (req, work) =>
    requestSession(sessions, req, { readOnly: true }, ({ transaction, access }) => work({ transaction, access }));
  const commit = (req, work) =>
    requestSession(sessions, req, { recent: RECENT_AUTH_MONEY_MS }, ({ transaction, access, user }) =>
      work({ transaction, access, user }),
    );

  router.get(
    "/expenses/categories",
    reply(async (req, res) => {
      noQuery(req);
      res.json(
        await read(req, ({ transaction, access }) => {
          if (!access.hasGlobal("expenses.categories.read") && !access.hasGlobal("expenses.list.read"))
            controller.requirePermission(access, "expenses.categories.read");
          return controller.listCategories(transaction);
        }),
      );
    }),
  );
  router.get(
    "/expenses/vendors",
    reply(async (req, res) => {
      noQuery(req);
      res.json(
        await read(req, ({ transaction, access }) => {
          controller.requirePermission(access, "expenses.list.read");
          return controller.listVendors(transaction);
        }),
      );
    }),
  );
  router.get(
    "/expenses/recurrences",
    reply(async (req, res) => {
      noQuery(req);
      res.json(
        await read(req, ({ transaction, access }) => {
          controller.requirePermission(access, "expenses.recurring.read");
          return controller.listRecurrences(transaction);
        }),
      );
    }),
  );
  router.get(
    "/expenses/checklist",
    reply(async (req, res) => {
      res.json(
        await read(req, ({ transaction, access }) => {
          controller.requirePermission(access, "expenses.recurring.read");
          return controller.checklist(transaction, req.query);
        }),
      );
    }),
  );
  router.get(
    "/expenses/summary",
    reply(async (req, res) => {
      res.json(
        await read(req, ({ transaction, access }) => {
          controller.requirePermission(access, "expenses.summary.read");
          return controller.summary(transaction, req.query);
        }),
      );
    }),
  );
  router.get(
    "/expenses/:id",
    reply(async (req, res) => {
      noQuery(req);
      res.json(
        await read(req, ({ transaction, access }) => {
          controller.requirePermission(access, "expenses.list.read");
          return controller.expenseById(transaction, controller.idFromParams(req.params.id));
        }),
      );
    }),
  );
  router.get(
    "/expenses",
    reply(async (req, res) => {
      res.json(
        await read(req, ({ transaction, access }) => {
          controller.requirePermission(access, "expenses.list.read");
          return controller.listExpenses(transaction, req.query);
        }),
      );
    }),
  );

  router.use("/expenses", security.csrfProtection);

  router.post(
    "/expenses/categories",
    reply(async (req, res) => {
      noQuery(req);
      json(req);
      res.json(
        await commit(req, ({ transaction, access }) => {
          controller.requirePermission(access, "expenses.categories.manage");
          return controller.saveCategory(transaction, null, req.body);
        }),
      );
    }),
  );
  router.put(
    "/expenses/categories/:id",
    reply(async (req, res) => {
      noQuery(req);
      json(req);
      res.json(
        await commit(req, ({ transaction, access }) => {
          controller.requirePermission(access, "expenses.categories.manage");
          return controller.saveCategory(transaction, controller.idFromParams(req.params.id), req.body);
        }),
      );
    }),
  );
  router.post(
    "/expenses/vendors",
    reply(async (req, res) => {
      noQuery(req);
      json(req);
      res.json(
        await commit(req, ({ transaction, access }) => {
          controller.requirePermission(access, "expenses.list.manage");
          return controller.createVendor(transaction, req.body);
        }),
      );
    }),
  );
  router.post(
    "/expenses/recurrences",
    reply(async (req, res) => {
      noQuery(req);
      json(req);
      res.json(
        await commit(req, ({ transaction, access }) => {
          controller.requirePermission(access, "expenses.recurring.manage");
          return controller.saveRecurrence(transaction, null, req.body);
        }),
      );
    }),
  );
  router.put(
    "/expenses/recurrences/:id",
    reply(async (req, res) => {
      noQuery(req);
      json(req);
      res.json(
        await commit(req, ({ transaction, access }) => {
          controller.requirePermission(access, "expenses.recurring.manage");
          return controller.saveRecurrence(transaction, controller.idFromParams(req.params.id), req.body);
        }),
      );
    }),
  );
  router.post(
    "/expenses",
    reply(async (req, res) => {
      noQuery(req);
      json(req);
      res.json(
        await commit(req, ({ transaction, access }) => {
          controller.requirePermission(access, "expenses.list.manage");
          return controller.createExpense(transaction, req.body);
        }),
      );
    }),
  );
  router.put(
    "/expenses/:id",
    reply(async (req, res) => {
      noQuery(req);
      json(req);
      res.json(
        await commit(req, ({ transaction, access }) => {
          controller.requirePermission(access, "expenses.list.manage");
          return controller.updateExpense(transaction, controller.idFromParams(req.params.id), req.body);
        }),
      );
    }),
  );
  router.post(
    "/expenses/:id/annul",
    reply(async (req, res) => {
      noQuery(req);
      json(req);
      res.json(
        await commit(req, ({ transaction, access, user }) => {
          controller.requirePermission(access, "expenses.list.manage");
          return controller.annulExpense(transaction, user, controller.idFromParams(req.params.id), req.body);
        }),
      );
    }),
  );
  return router;
}

module.exports = { createExpenseRoutes };
