"""Предварительная оценка напряжения обычной 12-вольтовой стартерной АКБ."""
from math import isfinite
from statistics import median

SOURCE = "https://www.varta-automotive.com/en/knowledge/articles/article-details/testing-the-battery---step-by-step"
SCENARIOS = {
    "Исходная модель ЛР № 3": (12.6, 9.5, 14.2),
    "Низкое напряжение покоя": (12.1, 9.1, 14.2),
    "Глубокая просадка": (12.6, 8.0, 14.2),
    "Нет подъёма после запуска": (12.6, 9.5, 12.4),
}


def evaluate(rest, low, running, rested=True):
    if not all(isfinite(x) and 0 <= x <= 20 for x in (rest, low, running)) or rest == 0:
        raise ValueError("Проверь показания в вольтах. Напряжение покоя должно быть выше нуля.")
    if low > rest:
        raise ValueError("Минимум выше напряжения покоя. Проверь порядок значений и момент запуска.")
    notes = []
    if not rested:
        notes.append("Уровень заряда не оценён. Нужен замер без нагрузки после периода покоя.")
    elif rest < 12.4:
        notes.append("Напряжение покоя ниже 12,4 В. Проверь заряд АКБ и повтори замер после зарядки по инструкции производителя.")
    else:
        notes.append("Напряжение покоя не ниже ориентира 12,4 В. Для оценки износа нужен отдельный тест.")
    if running <= rest:
        notes.append("После запуска напряжение не выросло. Сверь режим зарядки с документацией автомобиля и повтори проверку.")
    else:
        notes.append(f"После запуска напряжение выросло на {running-rest:.2f} В. Допустимый диапазон зависит от автомобиля и режима зарядки.")
    return rest-low, notes


def segment(t, u, start, end):
    if start >= end:
        raise ValueError("Конец запуска должен быть позже начала.")
    before = u[t < start]
    during = u[(t >= start) & (t < end)]
    after = u[t >= end]
    if min(map(len, (before, during, after))) < 1:
        raise ValueError("Нужны отсчёты до запуска, во время него и после.")
    return median(before), min(during), median(after[-max(1, len(after)//4):])


def report(st, rest, low, running, rested):
    try:
        drop, notes = evaluate(rest, low, running, rested)
    except ValueError as exc:
        st.warning(str(exc))
        return
    with st.container(border=True):
        st.subheader(f"Просадка при запуске · {drop:.2f} В")
        st.write(f"До запуска **{rest:.2f} В** → минимум **{low:.2f} В** → после запуска **{running:.2f} В**")
        for note in notes:
            st.write(note)
        st.caption("Пусковой минимум зависит от температуры, нагрузки и частоты измерений. По трём значениям нельзя определить ёмкость или причину просадки.")
        st.markdown(f"[Ориентир VARTA для обычных стартерных АКБ]({SOURCE})")


def manual(st):
    st.subheader("Показания мультиметра")
    st.caption("Для обычной свинцово-кислотной стартерной АКБ 12 В. Порог покоя не применяется к AGM, EFB и литиевым батареям в этом режиме.")
    a,b,c = st.columns(3)
    values = [col.number_input(title, min_value=0., max_value=20., value=None, step=.01,
                               placeholder="Введите напряжение")
              for col,title in zip((a,b,c), ("До запуска, В","Минимум при пуске, В","Двигатель работает, В"))]
    rested = st.checkbox("Первое значение измерено после периода покоя без нагрузки")
    if None in values:
        st.info("Введи все три показания для расчёта.")
    else:
        report(st, *values, rested)


def trace_report(st, frame, mode):
    t = frame.time_s.to_numpy(dtype=float)
    u = frame.voltage_v.to_numpy(dtype=float)
    if mode == "Файл CSV":
        if not st.checkbox("Разобрать один запуск двигателя по записи"):
            return
        a,b = st.columns(2)
        start = a.number_input("Начало пуска, с", value=None, step=.05)
        end = b.number_input("Конец пуска, с", value=None, step=.05)
        if start is None or end is None:
            return
        rested = st.checkbox("До запуска записан покой обычной 12-вольтовой АКБ без нагрузки")
    else:
        start, end, rested = 5., 6., True
    try:
        values = segment(t,u,start,end)
    except ValueError as exc:
        st.warning(str(exc))
        return
    st.caption(f"Пуск с {start:g} до {end:g} с. Расчёт по входным данным: медиана до пуска, минимум при пуске и медиана последней четверти отсчётов после пуска.")
    report(st,*values,rested)
