// SQL for the persistent experimental archive. The calculator has a separate TEMP table.
const schema = `
CREATE TABLE IF NOT EXISTS sensors(
 id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY, name text UNIQUE NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, sensor_id int NOT NULL REFERENCES sensors(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 frequency_hz int NOT NULL CHECK (frequency_hz>0), adc_bits int NOT NULL CHECK(adc_bits>0),
 settings bytea NOT NULL);
CREATE TABLE IF NOT EXISTS measurements(
 session_id bigint NOT NULL REFERENCES sessions(id), time_ms int NOT NULL CHECK(time_ms>=0),
 payload bytea NOT NULL, PRIMARY KEY(session_id,time_ms));`;
const queryList = `SELECT s.id::int id,s.created_at,d.name,s.frequency_hz,s.adc_bits,count(m.time_ms)::int AS n
 FROM sessions s JOIN sensors d ON d.id=s.sensor_id LEFT JOIN measurements m ON s.id=m.session_id
 GROUP BY s.id,d.name ORDER BY s.id DESC`;
const mode = "'cipher-algo=aes256'";
async function insert(tx, cfg, rows, key) {
  if (key.trim().length < 16 || !rows.length) throw Error("input");
  const sensor = (
    await tx.query(
      "INSERT INTO sensors(name) VALUES ('BatMon simulation') ON CONFLICT(name) DO UPDATE SET name=excluded.name RETURNING id",
    )
  ).rows[0].id;
  const sid = (
    await tx.query(
      `INSERT INTO sessions(sensor_id,frequency_hz,adc_bits,settings)
 VALUES ($1,$2,$3,pgp_sym_encrypt($4::text,$5::text,${mode})) RETURNING id::int id`,
      [sensor, cfg.fs, cfg.bits, JSON.stringify(cfg), key],
    )
  ).rows[0].id;
  const payloads = rows.map(([t, d]) => [t, JSON.stringify(d)]);
  for (let i = 0; i < rows.length; i += 100) {
    await tx.query(
      `INSERT INTO measurements(session_id,time_ms,payload)
    SELECT $1,(x->>0)::int,pgp_sym_encrypt(x->>1,$2::text,${mode}) FROM json_array_elements($3::json) x`,
      [sid, key, JSON.stringify(payloads.slice(i, i + 100))],
    );
  }
  const read = await load(tx, sid, key);
  if (
    JSON.stringify(read.rows) !== JSON.stringify(rows) ||
    JSON.stringify(read.cfg) !== JSON.stringify(cfg)
  )
    throw Error("mismatch");
  return { sid, read };
}
async function load(db, sid, key) {
  if (!Number.isSafeInteger(sid) || sid < 1 || !key) throw Error("input");
  const meta = (
    await db.query(
      "SELECT pgp_sym_decrypt(settings,$1::text) settings,frequency_hz,adc_bits FROM sessions WHERE id=$2",
      [key, sid],
    )
  ).rows[0];
  const cfg = JSON.parse(meta.settings);
  const rows = (
    await db.query(
      "SELECT time_ms,pgp_sym_decrypt(payload,$1::text) AS data FROM measurements WHERE session_id=$2 ORDER BY time_ms",
      [key, sid],
    )
  ).rows.map((r) => [r.time_ms, JSON.parse(r.data)]);
  if (
    cfg.fs !== meta.frequency_hz ||
    cfg.bits !== meta.adc_bits ||
    rows.length !== 20 * cfg.fs ||
    rows.some(([ms], i) => ms !== (i * 1000) / cfg.fs)
  )
    throw Error("grid");
  return { rows, cfg };
}
async function testStorage(db, cfg, rows) {
  const key = crypto.randomUUID();
  let grid = false,
    match = false,
    denied = false,
    attempt = false;
  try {
    await db.transaction(async (tx) => {
      // TEMP tables shadow the archive for this transaction only.
      await tx.exec(
        schema.replaceAll("CREATE TABLE IF NOT EXISTS", "CREATE TEMP TABLE"),
      );
      const { sid, read } = await insert(tx, cfg, rows, key);
      grid =
        read.rows.length === 400 && read.rows.every(([t], i) => t === 50 * i);
      match = JSON.stringify(read.rows) === JSON.stringify(rows);
      attempt = true;
      await tx.query(
        "SELECT pgp_sym_decrypt(payload,$1::text) FROM measurements WHERE session_id=$2 LIMIT 1",
        [crypto.randomUUID(), sid],
      );
      throw Error("unexpected decryption");
    });
  } catch (e) {
    if (!attempt || e.code !== "39000") throw e;
    denied = true;
  }
  await db.query("SELECT 1");
  return [grid, match, denied];
}
let open;
async function start() {
  const [{ PGlite }, { pgcrypto }] = await Promise.all([
    import("./pg/index.js"),
    import("./pg/contrib/pgcrypto.js"),
  ]);
  const db = new PGlite("idb://batmon-sessions-v1", {
    extensions: { pgcrypto },
  });
  await db.exec("CREATE EXTENSION IF NOT EXISTS pgcrypto;" + schema);
  return db;
}
async function run(op, args) {
  const db = await (open ??= start());
  if (op === "list")
    return {
      sessions: (await db.query(queryList)).rows,
      info: (
        await db.query(
          "SELECT current_setting('server_version') AS pg,extversion FROM pg_extension WHERE extname='pgcrypto'",
        )
      ).rows[0],
    };
  if (op === "hex")
    return (
      await db.query(
        "SELECT time_ms,encode(payload,'hex') ciphertext FROM measurements WHERE session_id=$1 ORDER BY time_ms LIMIT 10",
        [args[0]],
      )
    ).rows;
  if (op === "save")
    return db.transaction(async (tx) => (await insert(tx, ...args)).sid);
  if (op === "read") return load(db, ...args);
  if (op === "test") return testStorage(db, ...args);
  throw Error("input");
}
onmessage = async ({ data: { id, op, args } }) => {
  try {
    const work = async () => run(op, args);
    const value = await work();
    postMessage({ id, value });
  } catch (e) {
    postMessage({
      id,
      error: e.code === "39000" ? "wrong-key" : e.code || "storage",
    });
  }
};
