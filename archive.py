"""One fixed public teaching dataset. No user uploads are stored."""
import json
import os

import pandas as pd
import psycopg
from data import demo


def connect():
    return psycopg.connect(os.environ["DATABASE_URL"], connect_timeout=8,
                           options="-c statement_timeout=60000")


def initialize():
    frame = demo()
    with connect() as db:
        db.execute("CREATE EXTENSION IF NOT EXISTS pgcrypto")
        db.execute("""CREATE TABLE IF NOT EXISTS batmon_demo_v1 (
            time_ms integer PRIMARY KEY, payload bytea NOT NULL)""")
        if not db.execute("SELECT EXISTS(SELECT FROM batmon_demo_v1)").fetchone()[0]:
            rows = frame.to_json(orient="records", double_precision=15)
            db.execute("""INSERT INTO batmon_demo_v1
                SELECT round((v->>'time_s')::numeric * 1000)::integer,
                       pgp_sym_encrypt(v::text, %s, 'cipher-algo=aes256')
                FROM jsonb_array_elements(%s::jsonb) AS a(v)
                ON CONFLICT DO NOTHING""", (os.environ["DEMO_KEY"], rows))


def read():
    with connect() as db:
        db.execute("SET TRANSACTION READ ONLY")
        version = db.execute("SELECT extversion FROM pg_extension WHERE extname='pgcrypto'").fetchone()[0]
        rows = db.execute("""SELECT time_ms, encode(substring(payload from 1 for 24),'hex'),
            pgp_sym_decrypt(payload, %s) FROM batmon_demo_v1 ORDER BY time_ms""",
            (os.environ["DEMO_KEY"],)).fetchall()
    if [r[0] for r in rows] != list(range(0,20000,50)):
        raise ValueError("Incomplete demo")
    frame = pd.DataFrame([json.loads(r[2]) for r in rows])
    frame = frame[["time_s","voltage_v","code","adc_v","ema_v"]]
    return version, [(r[0],r[1]) for r in rows[:5]], frame


if __name__ == "__main__":
    initialize()
