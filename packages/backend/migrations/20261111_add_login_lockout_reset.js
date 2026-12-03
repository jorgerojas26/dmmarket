exports.config = { transaction: false, scope: "dmmarket" };

const { SUPERUSER_ROLE_ID } = require("../auth/initial-administrator");
const ADMIN_ROLES = [SUPERUSER_ROLE_ID, "9a5f7364-12b7-4ff2-8f0e-4f4723c73101"];
const CAPABILITY = "access.recovery.unlock";

exports.up = async (knex) => {
  if (!(await knex.schema.hasTable("dmmarket_auth_role_capabilities"))) return;
  for (const roleId of ADMIN_ROLES) {
    if (!(await knex("dmmarket_auth_roles").where("id", roleId).first())) continue;
    if (await knex("dmmarket_auth_role_capabilities").where({ role_id: roleId, capability: CAPABILITY }).first())
      continue;
    await knex("dmmarket_auth_role_capabilities").insert({ role_id: roleId, capability: CAPABILITY });
  }
};

exports.down = async () => {
  throw new Error("El permiso de desbloqueo de inicio de sesión no se retira automáticamente.");
};
