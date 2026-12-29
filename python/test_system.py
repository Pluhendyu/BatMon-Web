import unittest
import numpy as np

from signal_model import generate_signal
from processing import process_signal, simulate_adc, sample_buffered


class TestBatteryMonitoring(unittest.TestCase):

    def test_signal_length(self):
        """Проверка количества отсчётов."""
        t, u = generate_signal()
        self.assertEqual(len(t), 2000)
        self.assertEqual(len(u), 2000)

    def test_reproducibility(self):
        """Проверка воспроизводимости сигнала."""
        _, u1 = generate_signal()
        _, u2 = generate_signal()
        np.testing.assert_array_equal(u1, u2)

    def test_voltage_drop(self):
        """Проверка просадки напряжения."""
        t, u = generate_signal(noise_std=0)
        self.assertTrue(np.all(u[t < 5] == 12.6))
        self.assertTrue(np.all(u[(t >= 5) & (t < 6)] == 9.5))

    def test_buffer(self):
        """Проверка кольцевого буфера."""
        _, u = generate_signal()
        _, buffer = process_signal(u)
        self.assertEqual(len(buffer), 100)
        np.testing.assert_array_equal(list(buffer), u[-100:])

    def test_ema(self):
        """Проверка алгоритма EMA."""
        values = [10.0, 12.0, 10.0]
        filtered, _ = process_signal(values, alpha=0.5)
        np.testing.assert_allclose(filtered, [10, 11, 10.5])

    def test_noise_reduction(self):
        """Проверка снижения шума."""
        t, u = generate_signal()
        filtered, _ = process_signal(u)
        self.assertLess(filtered[t < 5].std(), u[t < 5].std())

    def test_invalid_parameters(self):
        """Проверка обработки некорректных параметров."""
        with self.assertRaises(ValueError):
            process_signal([12.6], alpha=1.5)

        with self.assertRaises(ValueError):
            process_signal([12.6], buffer_size=0)


class TestADC(unittest.TestCase):

    def test_sampling(self):
        """Проверка частоты дискретизации."""
        t, u = generate_signal()
        ta, sampled, _, _ = simulate_adc(t, u, fs=20)

        self.assertEqual(len(ta), 400)
        np.testing.assert_allclose(np.diff(ta), 0.05)
        np.testing.assert_array_equal(sampled, u[::5])

    def test_adc_range(self):
        """Проверка диапазона цифровых кодов."""
        t, u = generate_signal()
        _, _, codes, _ = simulate_adc(t, u, bits=10)

        self.assertTrue(np.all(codes >= 0))
        self.assertTrue(np.all(codes <= 1023))

    def test_quantization_error(self):
        """Проверка погрешности квантования."""
        t, u = generate_signal()
        _, sampled, _, quantized = simulate_adc(t, u)

        step = 16 / 1023
        error = np.abs(quantized - sampled)

        self.assertLessEqual(error.max(), step / 2 + 1e-12)

    def test_adc_clipping(self):
        """Проверка ограничения входного напряжения."""
        t = np.arange(4) * 0.01
        u = np.array([-1.0, 0.0, 16.0, 18.0])

        _, _, codes, _ = simulate_adc(t, u, fs=100)

        np.testing.assert_array_equal(codes, [0, 0, 1023, 1023])

    def test_input_buffer(self):
        """Проверка входного буфера."""
        u = np.arange(253)
        result = sample_buffered(u, stride=7)

        np.testing.assert_array_equal(result, u[::7])

    def test_invalid_adc_parameters(self):
        """Проверка некорректных параметров АЦП."""
        t, u = generate_signal()

        with self.assertRaises(ValueError):
            simulate_adc(t, u, fs=0)

        with self.assertRaises(ValueError):
            simulate_adc(t, u, bits=0)

        with self.assertRaises(ValueError):
            simulate_adc(t, u, v_ref=0)

        with self.assertRaises(ValueError):
            simulate_adc(t, u, fs=200)


if __name__ == "__main__":
    unittest.main(verbosity=2)
