import numpy as np


def generate_signal(duration=20.0, dt=0.01, noise_std=0.08, seed=42, rest=12.6, low=9.5, high=14.2):
    """Формирование модели напряжения автомобильной АКБ."""

    # Формирование временной оси
    t = np.arange(0, duration, dt)

    # Напряжение аккумулятора в состоянии покоя
    voltage = np.full(t.shape, rest, dtype=float)

    # Просадка напряжения при запуске двигателя
    voltage[(t >= 5) & (t < 6)] = low

    # Экспоненциальное восстановление напряжения
    recovery = t >= 6
    elapsed = t[recovery] - 6

    voltage[recovery] = high - (high - low) * np.exp(-elapsed / 0.8)

    # Моделирование измерительного шума
    rng = np.random.default_rng(seed)
    voltage += rng.normal(0, noise_std, size=t.size)

    return t, voltage
