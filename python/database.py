"""BatMon — история измерений ЛР 4. Чтение существующей локальной базы."""
import json
import math
from dataclasses import dataclass
from getpass import getpass


@dataclass(frozen=True)
class Measurement:
    time_ms: int
    raw_v: float
    code: int
    adc_v: float
    ema_v: float


def connect(password):
    import psycopg
    return psycopg.connect(
        host="127.0.0.1", port=5432, dbname="batmon", user="postgres",
        password=password, connect_timeout=5, autocommit=True,
        options="-c default_transaction_read_only=on",
    )


def history(db):
    return db.execute("""
        SELECT s.id, s.created_at, d.name, s.frequency_hz, s.adc_bits,
               COUNT(m.time_ms)
        FROM public.sessions s
        JOIN public.sensors d ON s.sensor_id = d.id
        LEFT JOIN public.measurements m ON m.session_id = s.id
        GROUP BY s.id, d.name
        ORDER BY s.created_at DESC, s.id DESC
    """).fetchall()


def decode(rows):
    points = []
    for ms, payload in rows:
        if type(ms) is not int or ms < 0 or (points and ms <= points[-1].time_ms):
            raise ValueError("Нарушена последовательность времени.")
        data = json.loads(payload)
        if not isinstance(data, dict) or type(data.get("code")) is not int:
            raise ValueError("В измерении отсутствует целочисленный код АЦП.")
        for field in ("raw_v", "adc_v", "ema_v"):
            v = data.get(field)
            if type(v) not in (int, float) or not math.isfinite(v):
                raise ValueError(f"Некорректное поле {field}.")
        points.append(Measurement(ms, data["raw_v"], data["code"],
                                  data["adc_v"], data["ema_v"]))
    if not points:
        raise ValueError("Сеанс отсутствует или не содержит измерений.")
    return points


def load_session(db, sid, key):
    if type(sid) is not int or sid < 1:
        raise ValueError("Нужен положительный номер сеанса.")
    if not key:
        raise ValueError("Секретная фраза не введена.")
    rows = db.execute("""
        SELECT time_ms, pgp_sym_decrypt(payload, %s)
        FROM public.measurements WHERE session_id = %s
        ORDER BY time_ms
    """, (key, sid)).fetchall()
    return decode(rows)


def show(points):
    print("\nВремя, с   Вход, В    Код    АЦП, В    EMA, В")
    for p in points[:5]:
        print(f"{p.time_ms/1000:8.3f} {p.raw_v:9.4f} {p.code:6d} "
              f"{p.adc_v:9.4f} {p.ema_v:9.4f}")
    low = min(points, key=lambda p: p.adc_v)
    print(f"Расшифровано измерений: {len(points)}")
    print(f"Минимум на входе АЦП: {min(p.raw_v for p in points):.4f} В")
    print(f"Минимум после АЦП: {low.adc_v:.3f} В при t = {low.time_ms/1000:.3f} с")
    print(f"Минимум после EMA: {min(p.ema_v for p in points):.3f} В")


def main():
    import psycopg
    try:
        with connect(getpass("Пароль postgres: ")) as db:
            sessions = history(db)
            if not sessions:
                raise SystemExit("Нет сеансов. Сначала запусти python lab4.py")
            print("ID | Дата и время       | Датчик | Частота | Разрядность | Отсчёты")
            for sid, date, name, hz, bits, count in sessions:
                print(f"{sid} | {date:%d.%m.%Y %H:%M:%S} | {name} | "
                      f"{hz} Гц | {bits} бит | {count}")
            choice = input("ID сеанса (Enter — последний): ").strip()
            sid = int(choice) if choice else sessions[0][0]
            if sid not in {s[0] for s in sessions}:
                raise ValueError("Такого сеанса нет в списке.")
            key = getpass("Секретная фраза этого сеанса: ")
            points = load_session(db, sid, key)
        show(points)
    except psycopg.OperationalError:
        raise SystemExit("Проверь сервер PostgreSQL, базу batmon, порт 5432 и пароль.")
    except psycopg.Error as error:
        if error.sqlstate == "39000":
            raise SystemExit("Не удалось расшифровать данные. Проверь фразу и целостность записи.")
        raise SystemExit(f"Ошибка PostgreSQL {error.sqlstate}. Проверь таблицы и pgcrypto.")
    except ValueError as error:
        raise SystemExit(str(error))


if __name__ == "__main__":
    main()
