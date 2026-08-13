// Loads .env into process.env *before* the Next.js CLI resolves the port.
//
// Next.js reads .env itself, but only for application code, and only after the
// server port has already been chosen (see node_modules/next/dist/cli/next-dev.js:208,
// where the port comes from commander's -p / process.env.PORT). So PORT has to be in
// the environment before the CLI parses its arguments.
//
// Preloaded with --require rather than Node's --env-file because `next dev` forwards
// execArgv to its worker process via NODE_OPTIONS, and --env-file is rejected there.
// --require is allowed, and re-running this in the worker is harmless.
try {
  process.loadEnvFile('.env');
} catch {
  // No .env (fresh clone, CI): fall through to real env vars and Next.js defaults.
}
