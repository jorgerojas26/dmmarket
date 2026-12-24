exports.config = { transaction: false, scope: "dmmarket" };

const TABLE = "dmmarket_expense_recurrences";

exports.up = async (knex) => {
  if (!(await knex.schema.hasTable(TABLE))) return;
  if (!(await knex.schema.hasColumn(TABLE, "GeneradoHasta"))) {
    await knex.schema.alterTable(TABLE, (table) => {
      table.date("GeneradoHasta").nullable();
    });
  }
};

exports.down = async (knex) => {
  if (!(await knex.schema.hasTable(TABLE))) return;
  if (await knex.schema.hasColumn(TABLE, "GeneradoHasta")) {
    await knex.schema.alterTable(TABLE, (table) => {
      table.dropColumn("GeneradoHasta");
    });
  }
};
