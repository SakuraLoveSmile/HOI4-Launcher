// Wait for `vite preview` to accept connections.
//
// Every UI script used to poll its captured log for the address alone:
//
//   while (!log.includes("127.0.0.1:4178")) { ... }
//
// The *failure* line contains that same address:
//
//   error when starting preview server:
//   Error: listen EACCES: permission denied 127.0.0.1:4178
//
// so a server that never started looked ready, the loop exited immediately, and the
// script failed a few lines later with `ERR_CONNECTION_REFUSED` and a dump of the
// browser's error page — pointing at the test instead of at the port that was
// actually unavailable. Vite prints the ready address as `Local:   http://…`, so
// require that marker and fail loudly with the captured log otherwise.
export async function waitForPreview({
  server,
  getLog,
  origin,
  timeoutMs = 20000,
}) {
  const address = origin.replace(/^https?:\/\//, "");
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    // Vite colorizes the ready line even on a piped stdout ("Local:   http://…:
    // \x1b[1m4187\x1b[22m/"), so match on the log with ANSI escapes stripped.
    const log = getLog().replace(/\x1b\[[0-9;]*m/g, "");
    if (log.includes("Local:") && log.includes(address)) return;
    if (
      server.exitCode !== null ||
      /error when starting preview server|Error: listen /.test(log)
    )
      throw new Error(`Vite preview failed to start on ${origin}:\n${log}`);
    if (Date.now() > deadline)
      throw new Error(
        `Vite preview did not report ${origin} within ${timeoutMs} ms:\n${log}`,
      );
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

// Fixed ports are a real hazard: any local service can already own one (a proxy
// client held 4178 on this machine), and a test that hard-codes its port then fails
// for reasons that have nothing to do with the code under test. Asking the OS for a
// free port keeps each run independent.
export async function freePort() {
  const net = await import("node:net");
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.unref();
    probe.on("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}
