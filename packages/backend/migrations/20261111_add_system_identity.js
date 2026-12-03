exports.config = { transaction: false, scope: "dmmarket" };

exports.up = async (knex) => {
  if (await knex.schema.hasTable("dmmarket_identity")) return;
  await knex.schema.createTable("dmmarket_identity", (table) => {
    table.engine("InnoDB");
    table.charset("utf8");
    table.collate("utf8_bin");
    table.integer("id").primary();
    table.string("code", 6).notNullable();
    table.string("name", 48).notNullable();
    table.string("accent", 16).notNullable();
    table.string("mark", 16).notNullable();
  });
  await knex("dmmarket_identity").insert({
    id: 1,
    code: "DM",
    name: "Sistema de reportes",
    accent: "blue",
    mark: "circle",
  });
};

exports.down = async (knex) => {
  await knex.schema.dropTableIfExists("dmmarket_identity");
};
