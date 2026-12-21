const { CAPABILITIES } = require("@dmmarket/permissions");
const { SUPERUSER_ROLE_ID } = require("../auth/initial-administrator");

exports.config = { transaction: false, scope: "dmmarket" };

const ADMIN_ROLES = [SUPERUSER_ROLE_ID, "9a5f7364-12b7-4ff2-8f0e-4f4723c73101"];

exports.up = async (knex) => {
  if (!(await knex.schema.hasTable("dmmarket_auth_roles"))) return;
  const table = (await knex.schema.hasTable("dmmarket_auth_role_capabilities"))
    ? "dmmarket_auth_role_capabilities"
    : (await knex.schema.hasTable("dmmarket_auth_role_permissions"))
      ? "dmmarket_auth_role_permissions"
      : null;
  if (!table) return;
  const legacy = table === "dmmarket_auth_role_permissions";
  const capabilities = Object.keys(CAPABILITIES).filter((capability) => CAPABILITIES[capability].module === "expenses");
  for (const roleId of ADMIN_ROLES) {
    if (!(await knex("dmmarket_auth_roles").where("id", roleId).first())) continue;
    for (const capability of capabilities) {
      if (await knex(table).where({ role_id: roleId, capability }).first()) continue;
      await knex(table).insert({
        role_id: roleId,
        capability,
        ...(legacy ? { scope: "global" } : {}),
      });
    }
  }
};

exports.down = async () => {
  throw new Error("Los permisos de gastos no se retiran automáticamente.");
};
