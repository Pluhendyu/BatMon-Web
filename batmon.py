import streamlit as st
import pandas as pd
import plotly.graph_objects as go
from data import demo, parse_csv
from diagnostics import evaluate, segment, SCENARIOS, SOURCE
from batmon_pdf import build_pdf, fmt, LINES


def export(source, frame, analysis):
    st.download_button('Скачать PDF', build_pdf(source,frame,analysis),
                       'BatMon.pdf','application/pdf',icon=':material/picture_as_pdf:',
                       type='primary',on_click='ignore')


def result(values,rested,window=None):
    try:
        drop,notes=evaluate(*values,rested)
    except ValueError as exc:
        st.warning(str(exc))
        return None
    with st.container(border=True):
        st.subheader('Просадка при запуске · '+fmt(drop)+' В')
        for col,name,val in zip(st.columns(3),['До запуска','Минимум при пуске','После запуска'],values):
            col.metric(name,fmt(val)+' В')
        if rested and values[0]<12.4:
            st.warning(notes[0])
        else:
            st.write(notes[0])
        if values[2]<=values[0]:
            st.warning(notes[1])
        else:
            st.write(notes[1])
        st.caption('Температура и нагрузка влияют на минимум. По напряжению нельзя определить ёмкость или причину просадки.')
        if rested:
            st.markdown(f'[Ориентир напряжения покоя · VARTA]({SOURCE})')
    return values,rested,window


def main():
    st.set_page_config(page_title='BatMon · Анализ запуска',layout='wide',page_icon=':material/battery_charging_full:')
    st.markdown("""<style>
    .block-container{padding-top:4rem;padding-bottom:2rem;max-width:1280px}
    [data-testid="stSidebarUserContent"]{padding-top:2rem}
    h1,h2,h3{letter-spacing:-.035em}
    div[data-testid="stMetricValue"]{font-variant-numeric:tabular-nums;font-size:clamp(1.25rem,2.1vw,2rem)}
    div[data-testid="stMetric"]{border-left:3px solid #21b39c;padding-left:14px}
    [data-testid="stRadio"] label{padding:.35rem 0}
    [data-testid="stBaseButton-primary"]{background:#087567;border-color:#087567;color:white}
    </style>""",unsafe_allow_html=True)
    with st.sidebar:
        st.title('BatMon')
        st.caption('Мониторинг АКБ  /  12 В')
        st.divider()
        mode=st.radio('Источник данных',['Модель АКБ','Ручной ввод','Файл CSV','PostgreSQL'])
        if mode=='Модель АКБ':
            scenario=st.selectbox('Сценарий',list(SCENARIOS))
        st.divider()
        st.caption('Оценка напряжения покоя рассчитана на обычную стартерную АКБ. Для AGM, EFB и литиевых батарей нужны другие ориентиры.')
    if mode=='Ручной ввод':
        st.title('Показания мультиметра')
        st.caption('Введите три значения в вольтах. Результат обновится после подтверждения ввода.')
        with st.container(border=True):
            values=[col.number_input(label,0.,20.,value=None,step=.01,placeholder='Введите напряжение')
                    for col,label in zip(st.columns(3),['До запуска, В','Минимум при пуске, В','Двигатель работает, В'])]
            rested=st.checkbox('Первый замер сделан после периода покоя без нагрузки')
        if None not in values:
            data=result(values,rested)
            if data:
                export('Ручной ввод · Показания мультиметра',None,data)
        return
    if mode=='Модель АКБ':
        st.title(scenario)
        st.caption('Модель АКБ   /   20 Гц   /   АЦП 10 бит   /   Сглаживание EMA 0,15')
        frame=demo(scenario)
        source='Модель АКБ · '+scenario
    elif mode=='Файл CSV':
        st.title('Анализ записи')
        st.caption('Столбцы time_s и voltage_v · UTF-8 · До 5 МБ и 50 000 строк')
        st.info('Файл обрабатывается на сервере. Используйте обезличенные данные.')
        upload=st.file_uploader('Выберите файл',type=['csv'])
        if upload is None:
            return
        try:
            frame=parse_csv(upload.getvalue())
        except (ValueError,UnicodeError,pd.errors.ParserError):
            st.error('Проверьте заголовки, числовые значения и порядок времени. Требуется от 2 до 50 000 строк без повторов времени.')
            return
        source='Запись из CSV · EMA по входным отсчётам'
    elif mode=='PostgreSQL':
        import archive
        st.title('Архив измерений')
        st.caption('Открытая учебная запись · 20 Гц · АЦП 10 бит. Сервер расшифровывает её для всех посетителей. Загруженные файлы и ручные замеры в архив не попадают.')
        try:
            version,preview,frame=st.cache_data(ttl=300,show_spinner='Чтение архива…')(archive.read)()
        except (archive.psycopg.Error,KeyError,ValueError):
            st.error('Архив недоступен. Проверьте конфигурацию базы и ключ на сервере. Остальные режимы работают отдельно.')
            return
        source='PostgreSQL · Учебная запись'
        with st.expander(f'pgcrypto {version} · AES-256 · Фрагменты шифротекста'):
            st.dataframe(pd.DataFrame(preview,columns=['Время, мс','Первые 24 байта, hex']),hide_index=True)
    t=frame.time_s.to_numpy(dtype=float)
    u=frame.voltage_v.to_numpy(dtype=float)
    i=u.argmin()
    items=[('Отсчёты',str(len(t))),('Минимум на входе',fmt(u[i],4)+' В'),('Время минимума',fmt(t[i],3)+' с')]
    if 'adc_v' in frame:
        items.append(('Минимум АЦП',fmt(frame.adc_v.min(),3)+' В'))
    items.append(('Минимум EMA',fmt(frame.ema_v.min(),3)+' В'))
    for col,(label,val) in zip(st.columns(len(items)),items):
        col.metric(label,val)
    window=(5.,6.)
    rested=True
    if mode=='Файл CSV':
        window=None
        if st.checkbox('Выбрать интервал запуска'):
            a,b=st.columns(2)
            start=a.number_input('Начало, с',value=None,step=.05)
            end=b.number_input('Конец, с',value=None,step=.05)
            rested=st.checkbox('До запуска записан покой обычной 12-вольтовой АКБ без нагрузки')
            if None not in (start,end):
                window=(start,end)
    values=None
    if window:
        try:
            values=segment(t,u,*window)
        except ValueError as exc:
            st.warning(str(exc))
            window=None
    with st.container(border=True):
        fig=go.Figure()
        for field,label,color in LINES:
            if field in frame:
                fig.add_scatter(x=t.tolist(),y=frame[field].tolist(),name=label,mode='lines',
                    line=dict(color=color,width=2.8 if field=='ema_v' else 1.5,shape='hv' if field=='adc_v' else 'linear'))
        if window:
            fig.add_vrect(x0=window[0],x1=window[1],fillcolor='#f6ad45',opacity=.13,line_width=0)
        fig.update_layout(height=345,hovermode='x unified',margin=dict(l=12,t=22,r=18,b=8),
                          legend=dict(orientation='h',y=1.03,x=1,xanchor='right'),
                          xaxis_title='Время, с',yaxis_title='Напряжение, В')
        st.plotly_chart(fig,width='stretch')
        if window:
            st.caption(f'Выделен пуск {fmt(window[0],3)}–{fmt(window[1],3)} с. Сравниваются медиана до пуска, минимум при пуске и медиана последней четверти отсчётов после пуска.')
    analysis=result(values,rested,window) if values else None
    export(source,frame,analysis)
    with st.expander('Таблица измерений'):
        st.dataframe(frame,hide_index=True)
        st.download_button('Скачать CSV',frame.to_csv(index=False).encode('utf-8-sig'),'batmon.csv','text/csv')


if __name__=='__main__':
    main()
