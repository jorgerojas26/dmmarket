const FLAGS = {
  expenses: "FEATURE_EXPENSES",
};

function features(env = process.env) {
  return Object.fromEntries(Object.entries(FLAGS).map(([key, name]) => [key, env[name] === "1"]));
}

module.exports = { features };
