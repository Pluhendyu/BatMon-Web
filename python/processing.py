from collections import deque

import numpy as np


def process_signal(values, alpha=0.15, buffer_size=100):
    """Буферизация и фильтрация измерений методом EMA."""

    # Проверка параметров
    if not 0 < alpha <= 1 or buffer_size < 1:
        raise ValueError("Проверьте параметры фильтра и буфера")

    # Создание кольцевого буфера
    buffer = deque(maxlen=buffer_size)

    # Список отфильтрованных значений
    filtered = []

    # Последовательный приём измерений
    for value in values:
        buffer.append(value)

        # Инициализация фильтра
        if not filtered:
            filtered.append(buffer[-1])
        else:
            # Экспоненциальное сглаживание
            filtered.append(alpha * buffer[-1] + (1 - alpha) * filtered[-1])

    return np.array(filtered), buffer


def sample_buffered(u, stride, size=100):
    """Буферизация входного сигнала и отбор отсчётов."""

    if size < 1:
        raise ValueError("Размер буфера должен быть положительным")

    buffer = deque()
    samples = []

    for i, value in enumerate(u):
        buffer.append((i, value))

        # Обработка заполненного буфера
        if len(buffer) == size:
            samples.extend(
                v for j, v in buffer if j % stride == 0
            )
            buffer.clear()

    # Обработка оставшихся измерений
    samples.extend(
        v for j, v in buffer if j % stride == 0
    )

    return np.asarray(samples)


def simulate_adc(t, u, fs=20, bits=10, v_ref=16.0):
    """Моделирование аналого-цифрового преобразователя."""

    # Проверка параметров АЦП
    if fs <= 0 or not isinstance(bits, int) or bits < 1 or v_ref <= 0:
        raise ValueError("Проверь параметры АЦП")

    # Определение интервала отбора отсчётов
    ratio = 1 / ((t[1] - t[0]) * fs)
    stride = round(ratio)

    if stride < 1 or not np.isclose(ratio, stride):
        raise ValueError("Выбери частоту, на которую делится частота модели")

    # Дискретизация сигнала
    sampled = sample_buffered(u, stride)

    # Расчёт шага квантования
    step = v_ref / (2**bits - 1)

    # Преобразование напряжения в цифровой код
    codes = np.rint(np.clip(sampled, 0, v_ref) / step).astype(int)

    # Восстановление напряжения по цифровому коду
    return t[::stride], sampled, codes, codes * step
