"use strict";
(() => {
  const $ = (id) => document.getElementById(id);
  const form = $("settings"),
    F = (n, d = 3) => Number(n).toFixed(d).replace(".", ","),
    V = (n, d = 4) => F(n, d) + " В";
  const options = () =>
    Object.fromEntries([...new FormData(form)].map(([k, v]) => [k, Number(v)]));
  const standard = Object.fromEntries([...new FormData(form)].map(([k]) => {
    const el = form.elements.namedItem(k);
    const value = el.options ? [...el.options].find(o => o.defaultSelected).value : el.defaultValue;
    return [k, Number(value)];
  })),
    minimum = (a) => Math.min(...a),
    maximum = (a) => Math.max(...a);
  const pages = {
    model: [
      "ЛР № 2 · Обработка сигнала",
      "Моделирование запуска двигателя",
      "Сравните исходный сигнал и экспоненциальное скользящее среднее (EMA). Стартер включается на пятой секунде и работает одну секунду.",
    ],
    adc: [
      "ЛР № 3 · АЦП",
      "Измерительный канал",
      "Отбор отсчётов, квантование, восстановление напряжения и фильтрация EMA.",
    ],
    studies: [
      "ЛР № 3 · Численные эксперименты",
      "Частота и разрядность",
      "Во всех опытах используется один исходный сигнал. В первом меняется сетка времени, во втором — число уровней АЦП.",
    ],
    archive: [
      "ЛР № 4 · PostgreSQL и pgcrypto",
      "Хранилище",
      "Откройте сеанс с этого устройства или сохраните новый на вкладке «Измерительный канал».",
    ],
    checks: [
      "ЛР № 2–4 · Тестирование",
      "Проверки системы",
      "Проверяется стандартный эксперимент из отчётов независимо от текущих настроек.",
    ],
  };
  const labels = ["Время, мс", "Вход, В", "Код", "АЦП, В", "EMA, В"];
  let page,
    revision = 0,
    current,
    selected,
    readRev = 0,
    pending,
    saving = false,
    loading = false;
  function status(id, text, cls = "") {
    $(id).textContent = text;
    $(id).className = cls;
  }
  function showFailure(id, e) {
    const msg = {
      worker: location.hostname==="127.0.0.1" ? "Не загрузился модуль. Проверьте окно Start.cmd и обновите страницу после запуска сервера." : "Не загрузился модуль. Проверьте доступ к файлам сайта.",
      "wrong-key":
        "Неверная фраза или повреждённая запись. Попробуйте ещё раз.",
      locked: "Хранилище открыто в другой вкладке. Закройте её и повторите.",
      context: "Откройте сайт через HTTPS или локальный сервер.",
      storage:
        "Ошибка хранилища. Проверьте доступ к IndexedDB и свободное место.",
    };
    status(
      id,
      msg[e.message] ||
        "Операция не завершена. Проверьте загрузку файлов и перезагрузите страницу.",
      "bad",
    );
  }
  const stats = (pairs, extraClass = "") =>
    '<div class="stats' + (extraClass ? " " + extraClass : "") + '">' +
    pairs
      .map(([label, value, note]) =>
        "<div>" + label + "<b>" + value + "</b>" +
        (note ? "<small>" + note + "</small>" : "") + "</div>")
      .join("") +
    "</div>";
  const table = (heads, rows) =>
    '<div class="scroll"><table><thead><tr>' +
    heads.map((h) => "<th>" + h + "</th>").join("") +
    "</tr></thead><tbody>" +
    rows
      .map(
        (r) => "<tr>" + r.map((v) => "<td>" + v + "</td>").join("") + "</tr>",
      )
      .join("") +
    "</tbody></table></div>";
  const figure = (id, title, cls = "") =>
    "<figure><figcaption>" +
    title +
    '<button class="small imageExport" type="button" data-plot="' +
    id +
    '" aria-label="Сохранить PNG · ' +
    title +
    '">PNG ↓</button></figcaption><div id="' +
    id +
    '" class="plot ' +
    cls +
    '"></div></figure>';
  const tools =
    '<div class="tools"><button id="csv">Скачать CSV</button><button id="pdf">Печать / PDF</button></div>';
  const colors = ["#3278ae", "#008573", "#ce6213", "#b33e62"];
  function trace(x, y, name, c, shape = "linear") {
    return {
      type: "scatter",
      mode: "lines",
      name,
      x,
      y,
      line: { color: colors[c], width: c === 2 ? 2.3 : 1.45, shape },
      hovertemplate: "%{x:.3f} с · %{y:.5f}<extra>" + name + "</extra>",
    };
  }
  function plot(id, series, range = null, unit = "В", extra = {}) {
    const axis = {
      gridcolor: "#e4edf3",
      zerolinecolor: "#bdcfdc",
      automargin: true,
    };
    const layout = {
      font: { family: "system-ui", size: 12, color: "#405c70" },
      margin: { l: 60, r: 18, b: 46, t: 12 },
      xaxis: {
        ...axis,
        title: { text: "Время, с" },
        ...(range ? { range } : {}),
      },
      yaxis: { ...axis, title: { text: unit } },
      hovermode: "x unified",
      separators: ", ",
      legend: { orientation: "h", x: 0, y: -0.25 },
      showlegend: series.length > 1,
      ...extra,
    };
    return Plotly.newPlot($(id), series, layout, {
      responsive: true,
      displaylogo: false,
      displayModeBar: false,
      doubleClick: "reset",
    });
  }
  // Plotly sizes each SVG layer in screen pixels. Preserve its coordinates
  // while fitting all layers to the printable width, including with Ctrl+P.
  const printLayers = new Set();
  window.addEventListener("beforeprint", () => {
    for (const layer of document.querySelectorAll(".plot .svg-container > svg.main-svg")) {
      if (layer.hasAttribute("viewBox")) continue;
      const w = Number(layer.getAttribute("width"));
      const h = Number(layer.getAttribute("height"));
      if (w > 0 && h > 0) {
        layer.setAttribute("viewBox", `0 0 ${w} ${h}`);
        printLayers.add(layer);
      }
    }
  });
  window.addEventListener("afterprint", () => {
    for (const layer of printLayers) layer.removeAttribute("viewBox");
    printLayers.clear();
  });
  document.addEventListener("click", async (e) => {
    const id = e.target.dataset?.plot;
    if (!id) return;
    try {
      await Plotly.downloadImage($(id), {
        format: "png",
        filename: "BatMon_" + id,
        width: 1280,
        height: id === "frequency" ? 930 : 520,
      });
    } catch {
      window.alert("Не удалось сохранить PNG. Дождитесь отрисовки графика.");
    }
  });
  function csvField(value) {
    // Keep the full measurement precision and leave punctuation in labels intact.
    const text = typeof value === "number" ? String(value).replace(".", ",") : String(value);
    return /[;"\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
  }
  function download(name, head, rows) {
    // Russian Excel expects a semicolon delimiter and a BOM for UTF-8 detection.
    const text = [head, ...rows].map(row => row.map(csvField).join(";")).join("\r\n");
    const a = document.createElement("a");
    a.download = "BatMon_" + name + ".csv";
    a.href = URL.createObjectURL(
      new Blob(["\uFEFF", text, "\r\n"], { type: "text/csv;charset=utf-8" }),
    );
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  function destroy(id) {
    $(id)
      .querySelectorAll(".plot")
      .forEach((p) => Plotly.purge(p));
    $(id).replaceChildren();
  }
  function renderModel(d) {
    // Use the full series, before rounding. Choose the first occurrence on a plateau.
    const low = minimum(d.u), high = maximum(d.u), emaLow = minimum(d.smooth);
    const timeOf = (series, value) =>
      "при t = " + F(d.t[series.indexOf(value)], 2) + " с";
    const start = d.u.length - d.tail.length;
    $("view").innerHTML =
      stats([
        [
          "Снижение СКО",
          d.reduction === null ? "Нет разброса" : F(d.reduction, 2) + " %",
        ],
        ["СКО до EMA", V(d.std0)],
        ["СКО после EMA", V(d.std1)],
        ["Отсчёты", d.u.length],
        ["Минимум сигнала", V(low), timeOf(d.u, low)],
        ["Максимум сигнала", V(high), timeOf(d.u, high)],
        ["Минимум EMA", V(emaLow), timeOf(d.smooth, emaLow)],
        ["Размер буфера", d.tail.length, "последних отсчётов"],
      ], "modelStats") +
      figure("whole", "Напряжение за 20 секунд") +
      figure("zoom", "Покой · от 1 до 3 с") +
      '<div class="block">СКО рассчитано на первых 500 отсчётах. Вес нового измерения ' +
      F(d.cfg.alpha * 100, 0) +
      " %, предыдущего результата " +
      F((1 - d.cfg.alpha) * 100, 0) +
      " %. Разность минимумов " +
      V(emaLow - low) +
      ". Для глубины просадки сравнивайте данные до фильтрации.</div>" +
      "<details><summary>Кольцевой буфер · " +
      d.tail.length +
      " последних измерений</summary>" +
      table(
        ["Индекс", "Время, с", "Напряжение, В"],
        d.tail.map((v, i) => [start + i, F(d.t[start + i], 2), F(v, 5)]),
      ) +
      "</details>" +
      tools;
    const lines = () => [
      trace(d.t, d.u, "Исходный", 0),
      trace(d.t, d.smooth, "После EMA", 2),
    ];
    plot("whole", lines(), [0, 20]);
    const values = [...d.u.slice(100, 301), ...d.smooth.slice(100, 301)];
    const pad = Math.max(0.02, (maximum(values) - minimum(values)) * 0.06);
    plot("zoom", lines(), [1, 3], "В", {
      yaxis: {
        title: { text: "В" },
        range: [minimum(values) - pad, maximum(values) + pad],
        automargin: true,
      },
    });
    $("csv").onclick = () =>
      download(
        "model",
        ["Время, с", "Напряжение, В", "EMA, В"],
        d.t.map((t, i) => [t, d.u[i], d.smooth[i]]),
      );
  }
  function unpack(rows) {
    const data = rows.map(([t, a]) => [t, a.raw_v, a.code, a.adc_v, a.ema_v]);
    return {
      data,
      t: data.map((r) => r[0] / 1000),
      raw: data.map((r) => r[1]),
      codes: data.map((r) => r[2]),
      adc: data.map((r) => r[3]),
      ema: data.map((r) => r[4]),
    };
  }
  function detailRows(data) {
    return (
      "<details><summary>Таблица измерений · " +
      data.length +
      "</summary>" +
      table(
        labels,
        data.map(([t, v, c, a, y]) => [t, F(v, 5), c, F(a, 5), F(y, 5)]),
      ) +
      "</details>"
    );
  }
  function renderADC(d) {
    const { data, t, raw, codes, adc, ema } = unpack(d.rows),
      c = d.cfg;
    const bound = d.step / 2;
    $("view").innerHTML =
      stats([
        ["Отсчёты АЦП", data.length + " из " + d.u.length],
        ["Шаг", F(d.step) + " мВ"],
        ["RMSE", F(d.rmse) + " мВ"],
        ["Исходный минимум", V(minimum(d.u))],
        ["Минимум АЦП", V(minimum(adc), 3)],
        ["Минимум EMA", V(minimum(ema), 3)],
      ]) +
      '<div class="block">' +
      2 ** c.bits +
      " " +
      (c.bits === 10 ? "уровня" : "уровней") +
      " (коды 0–" +
      (2 ** c.bits - 1) +
      "). Получены коды " +
      minimum(codes) +
      "–" +
      maximum(codes) +
      ". Период " +
      1000 / c.fs +
      " мс. Минимум на входе АЦП " +
      V(minimum(raw)) +
      " при t = " +
      F(t[raw.indexOf(minimum(raw))]) +
      " с.<p>Максимальная ошибка " +
      F(d.peak) +
      " мВ. Половина шага " +
      F(bound) +
      " мВ." +
      (d.clipped
        ? " За пределами диапазона " +
          d.clipped +
          " отсч. Ошибка включает ограничение сигнала."
        : " Все отсчёты внутри диапазона.") +
      "</p></div>" +
      figure("cycle", "Сигнал на этапах обработки") +
      figure("start", "Участок пуска · от 4,5 до 7,5 с") +
      figure(
        "errorPlot",
        d.clipped
          ? "Ошибка преобразования с ограничением"
          : "Ошибка квантования",
      ) +
      detailRows(data) +
      tools;
    const lines = () => [
      trace(d.t, d.u, "Исходный", 0),
      trace(t, adc, "АЦП", 1, "hv"),
      trace(t, ema, "EMA", 2),
    ];
    plot("cycle", lines(), [0, 20]);
    plot("start", lines(), [4.5, 7.5]);
    plot("errorPlot", [trace(t, d.err, "Ошибка", 3)], [0, 20], "мВ");
    $("csv").onclick = () => download("adc", labels, data);
    $("selection").textContent =
      c.fs +
      " Гц · " +
      c.bits +
      " бит · " +
      data.length +
      " отсчётов. Для каждого измерения используется pgcrypto (AES-256). Сохраните фразу отдельно. Восстановить её нельзя.";
    $("savePanel").hidden = false;
  }
  function studies(d) {
    const frequencyLabels = ["Гц", "Отсчёты", "Мин., В", "Разница, мВ", "Время, с"];
    const resolutionLabels = ["Бит", "Шаг, мВ", "Макс. ошибка, мВ", "RMSE, мВ"];
    const f = d.freqs,
      b = d.bits,
      match = f.find((r) => Math.abs(r[3]) < 1e-9);
    const ratio = b[3][3] > 0 ? F(b[0][3] / b[3][3], 1) : "не определено";
    $("view").innerHTML =
      "<section><h2>1. Регистрация минимума до квантования</h2>" +
      table(
        frequencyLabels,
        f.map((r) => [r[0], r[1], F(r[2], 4), F(r[3]), F(r[4], 2)]),
      ) +
      "<p>Первый минимум исходного ряда при " +
      F(d.t[d.u.indexOf(minimum(d.u))], 2) +
      " с. Наименьшая из проверенных частот, давшая тот же минимум в этом опыте, — " +
      match[0] +
      " Гц.</p></section>" +
      figure(
        "frequency",
        "Фрагмент пуска · исходный сигнал и выборка",
        "tall",
      ) +
      "<section><h2>2. Разрядность при 20 Гц и 0–16 В</h2>" +
      table(
        resolutionLabels,
        b.map(([n, s, e, r]) => [n, F(s), F(e), F(r)]),
      ) +
      "<p>Отношение RMSE при 6 битах к RMSE при 12 битах — " +
      ratio +
      ". Более точное квантование не восстанавливает пропущенные между измерениями значения.</p>" +
      (d.u.some((v, i) => i % 5 === 0 && (v < 0 || v > 16))
        ? '<p class="bad">Часть отсчётов ограничена диапазоном 0–16 В.</p>'
        : "") +
      "</section>" +
      figure("resolution", "Среднеквадратическая ошибка") +
      '<div class="tools"><button id="freqCsv">CSV · Частота</button><button id="bitsCsv">CSV · Разрядность</button><button id="pdf">Печать / PDF</button></div>';
    const series = [],
      axes = { showlegend: false, hovermode: "closest" };
    [5, 20, 50].forEach((fs, i) => {
      const s = i ? String(i + 1) : "",
        stride = 100 / fs,
        chosen = (_, j) => j % stride === 0;
      series.push(
        { ...trace(d.t, d.u, "Исходный", 0), xaxis: "x" + s, yaxis: "y" + s },
        {
          ...trace(d.t.filter(chosen), d.u.filter(chosen), fs + " Гц", 2, "hv"),
          xaxis: "x" + s,
          yaxis: "y" + s,
        },
      );
      axes["xaxis" + s] = {
        range: [4.5, 7.5],
        anchor: "y" + s,
        gridcolor: "#e0ebf0",
        title: { text: i === 2 ? "Время, с" : "" },
      };
      axes["yaxis" + s] = {
        domain: [0.71 - 0.35 * i, 1 - 0.35 * i],
        anchor: "x" + s,
        title: { text: fs + " Гц · В" },
        automargin: true,
        gridcolor: "#e0ebf0",
      };
    });
    plot("frequency", series, null, "В", axes);
    plot(
      "resolution",
      [
        {
          type: "bar",
          marker: { color: colors[0] },
          x: b.map((r) => r[0] + " бит"),
          y: b.map((r) => r[3]),
          text: b.map((r) => F(r[3])),
          textposition: "outside",
          cliponaxis: false,
          hoverinfo: "y",
        },
      ],
      null,
      "мВ",
      {
        xaxis: { type: "category" },
        yaxis: {
          title: { text: "мВ" },
          range: [0, maximum(b.map((r) => r[3])) * 1.2 || 1],
        },
        bargap: 0.55,
      },
    );
    $("freqCsv").onclick = () => download("frequency", frequencyLabels, f);
    $("bitsCsv").onclick = () => download("resolution", resolutionLabels, b);
  }
  async function calculateView() {
    clearTimeout(pending);
    const rev = ++revision;
    current = null;
    $("savePanel").hidden = true;
    if (!["model", "studies", "adc"].includes(page)) return;
    if (!form.checkValidity()) {
      destroy("view");
      status("progress", "Проверьте значения полей.", "bad");
      return;
    }
    const cfg = options();
    status(
      "progress",
      "Запуск Python и расчёт сигнала… При первом открытии загружается NumPy.",
    );
    try {
      const result = await python("calculate", cfg);
      if (rev !== revision) return;
      destroy("view");
      ({ model: renderModel, adc: renderADC, studies })[page](result);
      const params = document.createElement("p");
      params.className = "printParams";
      params.textContent = "Покой / пуск / после пуска, В — " + [cfg.rest,cfg.low,cfg.high].map(x=>F(x,2)).join(" / ") +
        ". Шум σ = " + V(cfg.sigma,3) + ", seed " + cfg.seed +
        (page==="studies"?"":", α = "+F(cfg.alpha,2)) +
        (page==="adc"?" · "+cfg.fs+" Гц · "+cfg.bits+" бит · 0–"+V(cfg.ref,1):"");
      $("view").prepend(params);
      $("pdf").onclick = () => window.print();
      status("progress", "");
      current = result;
    } catch (e) {
      if (rev === revision) {
        destroy("view");
        showFailure("progress", e);
        console.error(e);
      }
    }
  }
  form.oninput = () => {
    $("alphaValue").value = F(options().alpha, 2);
    ++revision;
    current = null;
    $("savePanel").hidden = true;
    status("saveMsg", "");
    $("saveForm").reset();
    clearTimeout(pending);
    pending = setTimeout(calculateView, 140);
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    calculateView();
  };
  form.onreset = () =>
    setTimeout(() => {
      form.oninput();
      calculateView();
    }, 0);
  function clearRead() {
    ++readRev;
    destroy("restored");
    $("key3").value = "";
    status("readMsg", "");
  }
  $("clearRead").onclick = clearRead;
  async function chooseSession(id) {
    clearRead();
    selected = id;
    $("reader").hidden = false;
    $("selected").textContent = "Сеанс № " + id;
    $("hex").textContent = "Чтение…";
    $("reader").scrollIntoView({ block: "nearest" });
    try {
      const hex = await store("hex", id);
      if (id === selected)
        $("hex").textContent = hex
          .map((r) => r.time_ms + " мс · " + r.ciphertext)
          .join("\n\n");
    } catch (e) {
      showFailure("hex", e);
    }
  }
  async function refresh() {
    if (loading) return;
    loading = true;
    $("refresh").disabled = true;
    clearRead();
    $("reader").hidden = true;
    status("version", "Открываем PostgreSQL в браузере…");
    try {
      const { sessions, info } = await store("list");
      status(
        "version",
        "PostgreSQL " +
          info.pg +
          " · PGlite · pgcrypto " +
          info.extversion +
          " · Сеансов: " +
          sessions.length,
      );
      $("sessions").innerHTML = sessions.length
        ? table(
            ["Сеанс", "Дата и время", "Гц", "Бит", "Записей", ""],
            sessions.map((s) => [
              "№ " + s.id,
              new Date(s.created_at).toLocaleString("ru-RU"),
              s.frequency_hz,
              s.adc_bits,
              s.n,
              '<button data-id="' + s.id + '">Открыть</button>',
            ]),
          )
        : '<p>Здесь пока нет записей. <a href="#adc">Перейти к измерительному каналу</a></p>';
      $("sessions")
        .querySelectorAll("button")
        .forEach(
          (button) =>
            (button.onclick = () => chooseSession(+button.dataset.id)),
        );
    } catch (e) {
      showFailure("version", e);
    } finally {
      loading = false;
      $("refresh").disabled = false;
    }
  }
  $("refresh").onclick = refresh;
  $("saveForm").onsubmit = async (e) => {
    e.preventDefault();
    if (!current || saving || page !== "adc") return;
    const key = $("key1").value,
      { cfg, rows } = current;
    if (key.trim().length < 16 || key !== $("key2").value) {
      status("saveMsg", "Проверьте длину и совпадение фраз.", "bad");
      return;
    }
    saving = true;
    form.inert = true;
    const warn = event => {event.preventDefault(); event.returnValue = true;};
    window.addEventListener("beforeunload", warn);
    $("saveForm").reset();
    $("saveForm").querySelector("button").disabled = true;
    status(
      "saveMsg",
      "Идёт запись и контрольная расшифровка. Не закрывайте вкладку…",
    );
    try {
      const sid = await store("save", cfg, rows, key);
      status(
        "saveMsg",
        "Сеанс № " +
          sid +
          " сохранён. Все " +
          rows.length +
          " записей совпали с исходными.",
        "good",
      );
      if (page === "archive") {
        while (loading) await new Promise((r) => setTimeout(r, 150));
        await refresh();
      }
    } catch (e) {
      showFailure("saveMsg", e);
    } finally {
      saving = false;
      form.inert = false;
      window.removeEventListener("beforeunload",warn);
      $("saveForm").querySelector("button").disabled = false;
    }
  };
  $("readForm").onsubmit = async (e) => {
    e.preventDefault();
    const key = $("key3").value,
      id = selected;
    clearRead();
    const rev = readRev;
    status("readMsg", "Расшифровка и проверка по исходной модели…");
    try {
      const { cfg, rows } = await store("read", id, key);
      await python("verify", cfg, rows);
      if (readRev !== rev) return;
      const { data, t, raw, adc, ema } = unpack(rows);
      status(
        "readMsg",
        "Проверены временные метки и все четыре поля. Восстановлено " +
          data.length +
          " из " +
          data.length +
          " отсчётов.",
        "good",
      );
      $("restored").innerHTML =
        stats([
          ["Вход · мин.", V(minimum(raw))],
          ["АЦП · мин.", V(minimum(adc), 3)],
          ["EMA · мин.", V(minimum(ema), 3)],
        ]) +
        "<p>" +
        cfg.fs +
        " Гц · " +
        cfg.bits +
        " бит · 0–" +
        F(cfg.ref, 1) +
        " В · α = " +
        F(cfg.alpha, 2) +
        " · seed " +
        cfg.seed +
        "</p>" +
        figure("recovered", "Восстановленные отсчёты сеанса № " + id) +
        detailRows(data) +
        '<button id="exportRead">Скачать открытый CSV</button>';
      plot("recovered", [
        trace(t, raw, "Вход", 0),
        trace(t, adc, "АЦП", 1, "hv"),
        trace(t, ema, "EMA", 2),
      ]);
      $("exportRead").onclick = () => download("session_" + id, labels, data);
    } catch (e) {
      if (readRev === rev) showFailure("readMsg", e);
    }
  };
  $("testRun").onclick = async () => {
    $("testRun").disabled = true;
    $("testLog").replaceChildren();
    $("reference").hidden = true;
    status("testState", "Запускаем тесты Python…");
    try {
      const res = await python("checks");
      const log = document.createElement("code");
      log.textContent = res.log;
      const detail = document.createElement("details");
      detail.innerHTML =
        "<summary>Протокол Python · " + res.count + "</summary>";
      detail.append(log);
      $("testLog").append(detail);
      if (!res.ok || res.count !== 19) {
        status(
          "testState",
          "Обнаружены ошибки тестов Python. См. протокол.",
          "bad",
        );
        return;
      }
      status(
        "testState",
        "19 тестов Python пройдены. Проверяем pgcrypto на 400 записях…",
      );
      const d = await python("calculate", standard);
      const results = compareReports(d);
      const same = results.filter(r => r[4]).length;
      $("reference").hidden = false;
      status("refStatus","Совпало " + same + " из " + results.length + " значений.",same===results.length?"good":"bad");
      const headers = ["ЛР", "Показатель", "Отчёт", "Расчёт", "Итог"];
      // These values are fixed-precision strings, including trailing zeros.
      const rows = results.map(([n, k, a, b, ok]) =>
        [n, k, a.replace(".", ","), b.replace(".", ","), ok ? "Да" : "Нет"]);
      $("refTable").innerHTML = table(headers, rows.map(([n, k, a, b, verdict]) =>
        [n, k, a, b, verdict === "Да" ? '<span class="good">Да</span>' : '<span class="bad">Нет</span>']));
      $("refDownload").onclick = () => download("reference", headers, rows);
      $("refPrint").onclick=()=>window.print();
      const passed = await store("test", standard, d.rows);
      const names = [
        "400 записей с шагом 50 мс",
        "Совпадение всех полей после расшифровки",
        "Отклонение неверной фразы и доступность базы после ошибки",
      ];
      const list = document.createElement("ul");
      names.forEach((s, i) => {
        const li = document.createElement("li");
        li.textContent = (passed[i] ? "Пройдено · " : "Ошибка · ") + s;
        list.append(li);
      });
      $("testLog").append(list);
      status(
        "testState",
        "Пройдено " +
          (res.count + passed.filter(Boolean).length) +
          " из 22 проверок.",
        passed.every(Boolean) ? "good" : "bad",
      );
    } catch (e) {
      showFailure("testState", e);
    } finally {
      $("testRun").disabled = false;
    }
  };
  function navigate() {
    const tab = location.hash.slice(1);
    if (tab === "about") {
      const details = $("about").querySelector("details");
      details.open = true;
      details.querySelector("summary").focus({preventScroll: true});
      $("about").scrollIntoView();
      if (page) return;
    }
    page = Object.hasOwn(pages, tab) || tab === "manual" ? tab : "model";
    ++revision;
    if (!saving) status("saveMsg","");
    clearTimeout(pending);
    clearRead();
    $("saveForm").reset();
    $("phrase").value = "";
    $("decoded").textContent = "";
    document
      .querySelectorAll("nav a")
      .forEach((a) =>
        a.hash === "#" + page
          ? a.setAttribute("aria-current", "page")
          : a.removeAttribute("aria-current"),
      );
    $("manual").hidden = page !== "manual";
    $("lab").hidden = page === "manual";
    $("work").hidden = !["model", "studies", "adc"].includes(page);
    $("history").hidden = page !== "archive";
    $("tests").hidden = page !== "checks";
    $("converter").hidden = page !== "adc";
    $("smoothing").hidden = page === "studies";
    $("converter")
      .querySelectorAll("input,select")
      .forEach((x) => {
        if (!x.validity.valid) x.value = x.defaultValue;
      });
    destroy("view");
    if (tab !== "about") window.scrollTo(0, 0);
    if (page === "manual") return;
    const [topic, title, lead] = pages[page];
    status("topic", topic);
    status("heading", title);
    status("lead", lead);
    if (location.protocol === "file:") {
      status(
        "lead",
        "Запустите локальный сервер по инструкции из архива. Для Python и PostgreSQL нужен HTTP или HTTPS.",
        "bad",
      );
      $("work").hidden = $("history").hidden = $("tests").hidden = true;
      return;
    }
    if (page === "archive") refresh();
    if (!$("work").hidden) {
      const rendered = calculateView();
      if (tab === "about") rendered.then(() => {
        if (location.hash === "#about" && $("about").querySelector("details").open)
          $("about").scrollIntoView();
      });
    }
  }
  $("about").querySelector("details").addEventListener("toggle", (event) => {
    if (!event.target.open && location.hash === "#about")
      window.history.replaceState(null, "", "#" + page);
  });
  window.addEventListener("hashchange", navigate);
  navigate();
})();
