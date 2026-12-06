// eslint-disable-next-line @typescript-eslint/no-var-requires
const { migrator } = require("./build/umzug");

migrator.up().catch((error) => {
  // eslint-disable-next-line no-console
  console.error("Database migrations failed:", error);
  process.exit(1);
});
