"""BatMon — вычисления в Pyodide. Напряжение в В, время в с, погрешность в мВ."""
import json
import unittest
import io
import numpy as np
from signal_model import generate_signal
from processing import simulate_adc, process_signal
from database import decode


def calculate(params):
    cfg = json.loads(params)
    if any(type(x) not in (int,float) or not np.isfinite(x) for x in cfg.values()):
        raise ValueError('Некорректные настройки')
    fs, bits, ref, alpha = (cfg[k] for k in ('fs', 'bits', 'ref', 'alpha'))
    if fs not in (5,10,20,50,100) or bits not in (6,8,10,12) or not 1 <= ref <= 30:
        raise ValueError('Недопустимые параметры АЦП')
    t, u = generate_signal(noise_std=cfg['sigma'], seed=cfg['seed'],
                           rest=cfg['rest'], low=cfg['low'], high=cfg['high'])
    smooth, tail = process_signal(u, alpha)
    std0, std1 = (float(x[t < 5].std()) for x in (u, smooth))
    reduction = None if std0 < 1e-12 else 100 * (1 - std1/std0)
    ta, raw, codes, adc = simulate_adc(t, u, fs, bits, ref)
    ema, _ = process_signal(adc, alpha)
    rows = [[round(sec*1000), dict(raw_v=float(v), code=int(k), adc_v=float(a), ema_v=float(y))]
            for sec,v,k,a,y in zip(ta,raw,codes,adc,ema,strict=True)]
    err = (adc - raw) * 1000
    clipped = int(((raw < 0) | (raw > ref)).sum())
    frequencies, resolutions = [], []
    for f in (5,10,20,50,100):
        tx, s, _, _ = simulate_adc(t,u,fs=f)
        frequencies.append([f,len(s),s.min(),(s.min()-u.min())*1000,tx[s.argmin()]])
    for n in (6,8,10,12):
        _, s, _, q = simulate_adc(t,u,20,n,16.)
        e = (q-s)*1000
        resolutions.append([n,16000/(2**n-1),abs(e).max(),np.sqrt(np.mean(e**2))])
    return json.dumps(dict(cfg=cfg,t=t.tolist(),u=u.tolist(),smooth=smooth.tolist(),
        tail=list(tail),std0=std0,std1=std1,reduction=reduction,rows=rows,
        err=err.tolist(),clipped=clipped,step=ref*1000/(2**bits-1),
        rmse=np.sqrt(np.mean(err**2)),peak=abs(err).max(),
        freqs=frequencies,bits=resolutions),allow_nan=False)


def verify(params, recovered):
    rows = json.loads(recovered)
    decode([(ms,json.dumps(payload)) for ms,payload in rows])
    expected = json.loads(calculate(params))['rows']
    if len(expected)!=len(rows):
        raise ValueError('Неполный сеанс')
    for (ms,a),(ms2,b) in zip(expected, rows, strict=True):
        if ms!=ms2 or a['code']!=b['code'] or any(abs(a[k]-b[k])>1e-9 for k in a):
            raise ValueError('Расхождение с моделью')
    return True


def checks():
    import test_system, test_database
    suite = unittest.defaultTestLoader.loadTestsFromModule(test_system)
    suite.addTests(unittest.defaultTestLoader.loadTestsFromTestCase(test_database.TestReader))
    names = [case.shortDescription() for group in suite for case in
             (group if isinstance(group, unittest.TestSuite) else [group])]
    out = io.StringIO()
    result = unittest.TextTestRunner(stream=out,verbosity=2).run(suite)
    return json.dumps(dict(ok=result.wasSuccessful(),count=result.testsRun,
                           log=out.getvalue(),names=names))
