exports.config = { transaction: false, scope: "dmmarket" };

const { SUPERUSER_ROLE_ID } = require("../auth/initial-administrator");
const ADMIN_ROLES = [SUPERUSER_ROLE_ID, "9a5f7364-12b7-4ff2-8f0e-4f4723c73101"];
const RECONCILIATION = {
  id: "9a5f7364-12b7-4ff2-8f0e-4f4723c73110",
  name: "Conciliación bancaria",
  permissions: ["clients.receivables.read", "clients.receivables.reconcile"],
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
    const existing = await knex(table).where({ role_id: roleId, capability: "clients.receivables.reconcile" }).first();
    if (!existing)
      await knex(table).insert({
        role_id: roleId,
        capability: "clients.receivables.reconcile",
        ...(legacy ? { scope: "global" } : {}),
      });
  }
  if (!(await knex("dmmarket_auth_roles").where("id", RECONCILIATION.id).first())) {
    if (await knex("dmmarket_auth_roles").where("name", RECONCILIATION.name).first())
      throw new Error(`El rol ${RECONCILIATION.name} tiene un identificador distinto. Revisa el conflicto.`);
    await knex("dmmarket_auth_roles").insert({ id: RECONCILIATION.id, name: RECONCILIATION.name });
    await knex(table).insert(
      RECONCILIATION.permissions.map((capability) => ({
        role_id: RECONCILIATION.id,
        capability,
        ...(legacy ? { scope: "global" } : {}),
      })),
    );
  }
};

exports.down = async () => {
  throw new Error("Los permisos de conciliación bancaria no se retiran automáticamente.");
};
