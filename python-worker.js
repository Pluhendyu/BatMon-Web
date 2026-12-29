importScripts("runtime/pyodide.js");
async function boot() {
  const py = await loadPyodide({
    indexURL: new URL("runtime/", location.href).href,
  });
  await Promise.all([
    py.loadPackage("numpy"),
    ...[
      "processing",
      "signal_model",
      "database",
      "test_database",
      "test_system",
      "lab",
    ].map(async (name) => {
      const r = await fetch("python/" + name + ".py");
      if (!r.ok) throw Error("Missing " + name);
      py.FS.writeFile(name + ".py", await r.text());
    }),
  ]);
  py.runPython("from lab import calculate, checks, verify");
  return py;
}
let ready;
onmessage = async ({ data: { id, op, args } }) => {
  try {
    const py = await (ready ??= boot());
    const fn = py.globals.get(op);
    try {
      postMessage({
        id,
        value: JSON.parse(fn(...args.map((x) => JSON.stringify(x)))),
      });
    } finally {
      fn.destroy();
    }
  } catch (e) {
    postMessage({ id, error: String(e) });
  }
};
