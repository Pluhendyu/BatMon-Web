// The expected column is transcribed from the reports. The other column
// comes from the same Pyodide calculation that feeds graphs and CSV.
function compareReports(d) {
  const values = [];
  function check(lab, label, expected, actual) {
    const places = (expected.split(".")[1] || "").length;
    const value = Number(actual).toFixed(places);
    values.push([lab, label, expected, value, value === expected]);
  }
  const low = Math.min(...d.u);
  const rec = d.rows.map(([, p]) => p);
  const series = key => rec.map(p => p[key]);
  const raw = series("raw_v"), codes = series("code");
  check(1, "Отсчёты модели", "2000", d.u.length);
  check(1, "Значения в буфере", "100", d.tail.length);
  check(2, "СКО до EMA, В", "0.0767", d.std0);
  check(2, "СКО после EMA, В", "0.0211", d.std1);
  check(2, "Снижение СКО, %", "72.53", d.reduction);
  check(2, "Минимум сигнала, В", "9.2628", low);
  check(2, "Минимум EMA, В", "9.4562", Math.min(...d.smooth));
  check(2, "Разность минимумов, В", "0.1934", Math.min(...d.smooth)-low);
  check(3, "Момент минимума, с", "5.04", d.t[d.u.indexOf(low)]);
  check(3, "Шаг АЦП, мВ", "15.640", d.step);
  check(3, "Максимальная ошибка, мВ", "7.816", d.peak);
  check(3, "RMSE, мВ", "4.512", d.rmse);
  check(3, "Минимальный код", "595", Math.min(...codes));
  check(3, "Максимальный код", "920", Math.max(...codes));
  check(3, "Минимум на входе АЦП, В", "9.3072", Math.min(...raw));
  check(3, "Время минимума выборки, с", "5.80", d.rows[raw.indexOf(Math.min(...raw))][0]/1000);
  check(3, "Минимум АЦП, В", "9.306", Math.min(...series("adc_v")));
  check(3, "EMA после АЦП, минимум, В", "9.577", Math.min(...series("ema_v")));
  [5,10,20,50,100].forEach((hz,i) => {
    const r=d.freqs.find(a=>a[0]===hz) || [];
    check(3, hz+" Гц · отсчёты", String(hz*20), r[1]);
    check(3, hz+" Гц · минимум, В", i<3?"9.3072":"9.2628", r[2]);
    check(3, hz+" Гц · разница, мВ", i<3?"44.369":"0.000", r[3]);
  });
  [[6,"253.968","126.937","73.900"],[8,"62.745","31.204","18.548"],
    [10,"15.640","7.816","4.512"],[12,"3.907","1.950","1.164"]].forEach(([bits,...ref])=>{
    const r=d.bits.find(a=>a[0]===bits) || [];
    ref.forEach((v,i)=>check(3, bits+" бит · "+["шаг","макс. ошибка","RMSE"][i]+", мВ",v,r[i+1]));
  });
  check(4, "Размер серии", "400", rec.length);
  check(4, "Период, мс", "50", d.rows[1][0]-d.rows[0][0]);
  check(4, "Первое измерение, В", "12.6244", raw[0]);
  check(4, "Первый код", "807", codes[0]);
  check(4, "Первый уровень АЦП, В", "12.6217", rec[0].adc_v);
  return values;
}
