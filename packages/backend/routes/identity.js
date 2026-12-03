const express = require("express");
const { updateIdentity } = require("../controllers/identity");
const { forbidden } = require("../auth/router");

function createIdentityRoutes({ sessions, security }) {
  const router = express.Router();
  router.put("/identity", security.csrfProtection, async (req, res, next) => {
    try {
      if (!req.is("application/json")) throw Object.assign(new Error("Envía JSON."), { status: 415 });
      const value = await sessions.withSession(req.sessionID, {}, ({ transaction, access, user }) => {
        if (!access.hasGlobal("settings.preferences.read") || !access.hasGlobal("settings.preferences.update"))
          forbidden();
        return updateIdentity(transaction, user, req.body, req.query);
      });
      res.json(value);
    } catch (error) {
      next(error);
    }
  });
  return router;
}

module.exports = { createIdentityRoutes };
