"""python test_database.py — локально. Добавь --live для проверки PostgreSQL."""
import json
import secrets
import sys
import unittest
from getpass import getpass
from unittest.mock import Mock

from database import Measurement, connect, decode, history, load_session

LIVE = "--live" in sys.argv
SAMPLE = json.dumps(dict(raw_v=12.6, code=806, adc_v=12.606, ema_v=12.606))


class TestReader(unittest.TestCase):
    def test_decode(self):
        """Восстановление всех полей измерения"""
        self.assertEqual(decode([(0, SAMPLE)]),
                         [Measurement(0, 12.6, 806, 12.606, 12.606)])

    def test_empty(self):
        """Обработка пустого сеанса"""
        with self.assertRaises(ValueError):
            decode([])

    def test_time(self):
        """Отбраковка повторов и нарушения порядка отсчётов"""
        for ms in (50, 0):
            with self.assertRaises(ValueError):
                decode([(50, SAMPLE), (ms, SAMPLE)])

    def test_payload(self):
        """Отбраковка неполных и некорректных данных"""
        for text in ("{}", "invalid", SAMPLE.replace("12.6", "NaN", 1)):
            with self.assertRaises(ValueError):
                decode([(0, text)])

    def test_parameters(self):
        """Ключ и ID передаются отдельно от текста SQL"""
        db = Mock()
        db.execute.return_value.fetchall.return_value = [(0, SAMPLE)]
        load_session(db, 3, "demo-key")
        sql, params = db.execute.call_args.args
        self.assertNotIn("demo-key", sql)
        self.assertEqual(params, ("demo-key", 3))

    def test_bad_input(self):
        """Запрос не выполняется при пустом ключе или неверном ID"""
        db = Mock()
        for sid, key in [(0, "abc"), (1, ""), ("2", "abc")]:
            with self.assertRaises(ValueError):
                load_session(db, sid, key)
        db.execute.assert_not_called()


if LIVE:
    class TestPostgres(unittest.TestCase):
        @classmethod
        def setUpClass(cls):
            cls.db = connect(getpass("Пароль postgres: "))
            cls.addClassCleanup(cls.db.close)
            sessions = history(cls.db)
            if not sessions:
                raise RuntimeError("Сначала выполни python lab4.py")
            cls.sid, _, _, cls.hz, cls.bits, cls.count = sessions[0]
            print(f"\nПроверяется последний сеанс, ID {cls.sid}", flush=True)
            key = getpass("Секретная фраза последнего сеанса: ")
            cls.points = load_session(cls.db, cls.sid, key)

        def test_grid(self):
            """400 отсчётов с периодом 50 мс"""
            self.assertEqual((self.hz, self.bits, self.count), (20, 10, 400))
            self.assertEqual([p.time_ms for p in self.points], list(range(0, 20000, 50)))

        def test_model(self):
            """Расшифрованные данные совпадают с моделью BatMon"""
            from lab4 import model_rows
            expected = decode(model_rows(20, 10))
            self.assertEqual(len(expected), len(self.points))
            for a, b in zip(self.points, expected, strict=True):
                self.assertEqual((a.time_ms, a.code), (b.time_ms, b.code))
                for field in ("raw_v", "adc_v", "ema_v"):
                    self.assertAlmostEqual(getattr(a, field), getattr(b, field), places=9)

        def test_wrong_key(self):
            """pgcrypto отклоняет неверную секретную фразу"""
            import psycopg
            with self.assertRaises(psycopg.Error) as caught:
                load_session(self.db, self.sid, secrets.token_hex(32))
            self.assertEqual(caught.exception.sqlstate, "39000")
            self.assertEqual(self.db.execute("SELECT 1").fetchone(), (1,))


if __name__ == "__main__":
    if LIVE:
        sys.argv.remove("--live")
    unittest.main(verbosity=2)
