exports.config = { transaction: false, scope: "dmmarket" };

exports.up = async (knex) => {
  if (!(await knex.schema.hasTable("dmmarket_bank_statement_lines"))) return;
  if (!(await knex.schema.hasTable("dmmarket_bank_statement_claims"))) {
    await knex.schema.createTable("dmmarket_bank_statement_claims", (table) => {
      table.engine("InnoDB");
      table.charset("utf8");
      table.collate("utf8_general_ci");
      table.increments("Id").primary();
      table
        .integer("IdLine")
        .unsigned()
        .notNullable()
        .unique()
        .references("Id")
        .inTable("dmmarket_bank_statement_lines");
      table.string("OperacionId", 36).notNullable().unique();
      table.integer("IdRun").unsigned().nullable().index();
      table.string("ActorId", 36).nullable();
      table.dateTime("FechaRegistro").notNullable();
    });
  }
};

exports.down = async (knex) => {
  if (!(await knex.schema.hasTable("dmmarket_bank_statement_claims"))) return;
  const row = await knex("dmmarket_bank_statement_claims").count("* as count").first();
  if (Number(row.count) > 0)
    throw new Error(
      "No se puede revertir la migración con respaldos de conciliación vinculados a abonos. Conserva el historial.",
    );
  await knex.schema.dropTable("dmmarket_bank_statement_claims");
};
