const express = require("express");
const { requestSession } = require("../auth/resource-policy");
const { features } = require("../features");

function createFeatureRoutes({ sessions }) {
  const router = express.Router();
  router.get("/features", async (req, res, next) => {
    try {
      if (Object.keys(req.query).length) throw Object.assign(new Error("La consulta no es válida."), { status: 400 });
      res.json(await requestSession(sessions, req, { readOnly: true }, () => features()));
    } catch (error) {
      next(error);
    }
  });
  return router;
}

module.exports = { createFeatureRoutes };
