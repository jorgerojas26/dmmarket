const { validateGrants } = require("../auth/capabilities");
const { assertAuthSchema, lockAccessMutation, appendEvent } = require("../auth/identity");
const { roles } = require("../auth/default-roles");

exports.seed = async (db) => {
  await assertAuthSchema(db);
  await db.transaction(async (transaction) => {
    await lockAccessMutation(transaction);
    for (const role of roles) {
      const conflict = await transaction("dmmarket_auth_roles")
        .where("name", role.name)
        .whereNot("id", role.id)
        .first();
      if (conflict) throw new Error(`Ya existe un rol llamado ${role.name} con otro identificador.`);
      if (await transaction("dmmarket_auth_roles").where("id", role.id).first()) continue;
      const permissions = validateGrants(role.permissions.map((capability) => ({ capability })));
      await transaction("dmmarket_auth_roles").insert({ id: role.id, name: role.name });
      await transaction("dmmarket_auth_role_capabilities").insert(
        permissions.map((permission) => ({ role_id: role.id, ...permission })),
      );
      await appendEvent(transaction, {
        targetRoleId: role.id,
        action: "auth.default_role_created",
        reason: "installation-default-role",
        occurredMs: Date.now(),
      });
    }
  });
};
