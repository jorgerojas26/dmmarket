exports.config = { transaction: false, scope: "dmmarket" };

const { SUPERUSER_ROLE_ID } = require("../auth/initial-administrator");
const ADMIN_ROLES = [SUPERUSER_ROLE_ID, "9a5f7364-12b7-4ff2-8f0e-4f4723c73101"];
const CONCILIATION = {
  id: "9a5f7364-12b7-4ff2-8f0e-4f4723c73109",
  name: "Conciliación de abonos",
  permissions: ["clients.receivables.read", "clients.receivables.review"],
};

exports.up = async (knex) => {
  if (!(await knex.schema.hasTable("dmmarket_auth_roles"))) return;
  const table = (await knex.schema.hasTable("dmmarket_auth_role_capabilities"))
    ? "dmmarket_auth_role_capabilities"
    : (await knex.schema.hasTable("dmmarket_auth_role_permissions"))
      ? "dmmarket_auth_role_permissions"
      : null;
  if (!table) return;
  const legacy = table === "dmmarket_auth_role_permissions";
  for (const roleId of ADMIN_ROLES) {
    if (!(await knex("dmmarket_auth_roles").where("id", roleId).first())) continue;
    const existing = await knex(table).where({ role_id: roleId, capability: "clients.receivables.review" }).first();
    if (!existing)
      await knex(table).insert({
        role_id: roleId,
        capability: "clients.receivables.review",
        ...(legacy ? { scope: "global" } : {}),
      });
  }
  if (!(await knex("dmmarket_auth_roles").where("id", CONCILIATION.id).first())) {
    if (await knex("dmmarket_auth_roles").where("name", CONCILIATION.name).first())
      throw new Error(`El rol ${CONCILIATION.name} tiene un identificador distinto. Revisa el conflicto.`);
    await knex("dmmarket_auth_roles").insert({ id: CONCILIATION.id, name: CONCILIATION.name });
    await knex(table).insert(
      CONCILIATION.permissions.map((capability) => ({
        role_id: CONCILIATION.id,
        capability,
        ...(legacy ? { scope: "global" } : {}),
      })),
    );
  }
};

exports.down = async () => {
  throw new Error("Los permisos de conciliación no se retiran automáticamente.");
};
