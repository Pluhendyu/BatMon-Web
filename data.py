from io import BytesIO

import numpy as np
import pandas as pd

from pathlib import Path
from diagnostics import SCENARIOS


def smooth(samples):
    return pd.Series(samples).ewm(alpha=0.15, adjust=False).mean().to_numpy()


def demo(scenario=next(iter(SCENARIOS))):
    record = pd.read_csv(Path(__file__).with_name('example_batmon.csv'))
    t = record.time_s.to_numpy()
    u = record.voltage_v.to_numpy(copy=True)
    rest, low, running = SCENARIOS[scenario]
    if scenario != next(iter(SCENARIOS)):
        u[t < 5] += rest - 12.6
        u[(t >= 5) & (t < 6)] += low - 9.5
        after = t >= 6
        decay = np.exp(-(t[after] - 6) / 0.8)
        u[after] += (running - 14.2) * (1 - decay) + (low - 9.5) * decay
    time, raw = t, u
    codes = np.rint(np.clip(raw, 0, 16) * 1023 / 16).astype(int)
    adc = codes * 16.0 / 1023
    ema = smooth(adc)
    return pd.DataFrame(dict(time_s=time, voltage_v=raw, code=codes, adc_v=adc, ema_v=ema))


def parse_csv(content):
    if len(content) > 5_000_000:
        raise ValueError("Размер файла превышает 5 МБ.")
    header = content.split(b'\n', 1)[0]
    sep = ';' if b';' in header else ','
    frame = pd.read_csv(BytesIO(content), sep=sep, encoding='utf-8-sig',
                        dtype=str, usecols=['time_s', 'voltage_v'], nrows=50001)
    if not 2 <= len(frame) <= 50000:
        raise ValueError("Нужно от 2 до 50 000 измерений.")
    for col in ['time_s', 'voltage_v']:
        frame[col] = pd.to_numeric(frame[col].str.replace(',', '.', regex=False), errors='coerce')
    if not np.isfinite(frame.to_numpy(dtype=float)).all():
        raise ValueError("Есть пустые или нечисловые значения.")
    t = frame.time_s.to_numpy(dtype=float)
    if t[0] < 0 or np.any(np.diff(t) <= 0):
        raise ValueError("Время должно возрастать без повторов и начинаться с нуля или позже.")
    frame['ema_v'] = smooth(frame.voltage_v)
    return frame


