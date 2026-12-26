"""Одностраничный отчёт в памяти, без промежуточных файлов."""
from datetime import datetime
from io import BytesIO
from textwrap import wrap
from threading import RLock
from matplotlib.figure import Figure
from matplotlib.patches import Rectangle
from matplotlib import rc_context
from diagnostics import evaluate, SOURCE

_lock = RLock()
NAVY, TEAL, MUTED = '#102941', '#00796e', '#49647a'
LINES = [('voltage_v','Вход','#497fc9'),('adc_v','АЦП',TEAL),('ema_v','EMA','#de7921')]


def fmt(x, digits=2):
    return f'{x:.{digits}f}'.replace('.', ',')


def build_pdf(source, frame=None, analysis=None):
    with _lock, rc_context({'font.family':'DejaVu Sans','pdf.fonttype':42}):
        f = Figure(figsize=(8.27,11.69),facecolor='white')
        def rect(x,y,w,h,color):
            f.add_artist(Rectangle((x,y),w,h,transform=f.transFigure,facecolor=color,edgecolor='none',zorder=-1))
        def txt(x,y,s,size=10,color=NAVY,bold=False,**kw):
            return f.text(x,y,s,fontsize=size,color=color,weight='bold' if bold else 'normal',**kw)
        rect(0,.889,1,.111,NAVY)
        txt(.07,.938,'BatMon',23,'white',True)
        txt(.93,.945,datetime.now().strftime('%d.%m.%Y   %H:%M'),10,'#b8e4de',ha='right')
        txt(.07,.836,'Напряжение аккумулятора',20,NAVY,True)
        txt(.07,.805,source,11,MUTED)
        if analysis:
            levels, rested, window = analysis
            drop, notes = evaluate(*levels, rested)
            cards = [('До запуска', levels[0]),('При пуске',levels[1]),('После запуска',levels[2])]
        else:
            u=frame.voltage_v
            cards=[('Минимум',u.min()),('Среднее',u.mean()),('Максимум',u.max())]
        for j,(label,val) in enumerate(cards):
            x=.07+.293*j
            rect(x,.692,.274,.085,'#eaf5f3')
            txt(x+.016,.747,label,10,MUTED)
            txt(x+.016,.709,fmt(val)+' В',16,TEAL,True)
        ax=f.add_axes([.135,.425,.79,.193])
        ax.spines[:].set_visible(False)
        ax.tick_params(length=0,pad=6,colors=MUTED,labelsize=9)
        ax.set_axisbelow(True)
        ax.grid(axis='y',color='#d8e4ec',lw=.6)
        ax.set_ylabel('Напряжение, В',color=MUTED,fontsize=9)
        if frame is None:
            txt(.07,.646,'Показания мультиметра',12,NAVY,True)
            ax.bar(['До запуска','При пуске','После запуска'], levels, width=.52,
                   color=[TEAL,'#de7921',TEAL])
        else:
            txt(.07,.65,f'Запись напряжения   /   {len(frame)} отсч.',11,NAVY,True)
            for col,name,color in LINES:
                if col in frame:
                    ax.plot(frame.time_s,frame[col],color=color,lw=1.4 if col=='ema_v' else .8,
                            label=name,drawstyle='steps-post' if col=='adc_v' else 'default')
            ax.legend(loc='lower right',bbox_to_anchor=(1,1.05),ncol=3,fontsize=8,frameon=False)
            ax.set_xlabel('Время, с',color=MUTED,fontsize=9)
            ax.margins(x=.01)
            if analysis:
                ax.axvspan(*window,color='#efad56',alpha=.14)
        if analysis:
            txt(.07,.343,'Просадка при запуске     '+fmt(drop)+' В',15,TEAL,True)
            if window:
                txt(.07,.313,f'Интервал пуска: {fmt(window[0],3)}–{fmt(window[1],3)} с. Расчёт по входным отсчётам.',9,MUTED)
            else:
                txt(.07,.313,'Расчёт по трём введённым показаниям.',9,MUTED)
        else:
            txt(.07,.343,'Сводка записи',15,TEAL,True)
            notes=[f'Минимум входного сигнала {fmt(u.min(),4)} В зарегистрирован на отметке {fmt(frame.time_s.iloc[u.argmin()],3)} с.',
                   'Интервал пуска не выбран. Оценка просадки и напряжения покоя не выполнялась.']
        y=.275
        for note in notes:
            for line in wrap(note,78):
                txt(.07,y,line,10)
                y-=.019
            y-=.011
        rect(.07,.114,.86,.0015,'#c7d9de')
        txt(.07,.084,'Предварительная оценка для обычной стартерной АКБ 12 В.',9,MUTED,True)
        txt(.07,.063,'По напряжению нельзя определить остаточную ёмкость или причину просадки.',9,MUTED)
        if analysis and rested:
            txt(.07,.038,'Ориентир напряжения покоя · VARTA',9,TEAL,url=SOURCE)
        txt(.93,.038,'1 / 1',9,MUTED,ha='right')
        buf=BytesIO()
        f.savefig(buf,format='pdf')
        f.clear()
        return buf.getvalue()
