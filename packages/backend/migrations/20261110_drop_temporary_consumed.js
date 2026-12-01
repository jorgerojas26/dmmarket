exports.config = { transaction: false, scope: "dmmarket" };

exports.up = async (db) => {
  if (await db.schema.hasColumn("dmmarket_auth_users", "temporary_consumed"))
    await db.schema.alterTable("dmmarket_auth_users", (table) => table.dropColumn("temporary_consumed"));
};

exports.down = async () => {
  throw new Error("El uso único de la credencial temporal no se restaura automáticamente. Usa un respaldo revisado.");
};
