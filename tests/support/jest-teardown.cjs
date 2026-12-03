const { cleanupFixtureDatabases } = require("./test-database.cjs");

module.exports = async () => {
  await cleanupFixtureDatabases();
};
