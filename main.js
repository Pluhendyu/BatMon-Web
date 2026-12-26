const el=id=>document.getElementById(id), fields=['before','low','after'].map(el);
const volts=n=>n.toFixed(2).replace('.',',')+' В';
let record=null, sample=true, dbPromise=null, busy=false, saved=false;
function invalidate(){
 record=null;el('out').hidden=true;el('print').disabled=true;el('encrypt').disabled=true;
 el('sample').textContent='Введите показания и нажмите «Рассчитать».';
 el('err').textContent='';el('decoded').textContent='';
}
function calculate(){
 invalidate();
 const v=fields.map(f=>/^\d{1,2}([.,]\d{1,3})?$/.test(f.value.trim())?Number(f.value.trim().replace(',','.')):NaN);
 const [a,b,c]=v,rest=el('rest').checked;
 if(v.some(x=>!Number.isFinite(x)||x>20)||a===0){el('err').textContent='Введите от 0 до 20 В, до трёх знаков после запятой. Первое показание должно быть больше нуля.';return}
 if(b>a){el('err').textContent='Минимум при пуске выше исходного значения. Проверьте порядок замеров.';return}
 record={before_v:a,minimum_v:b,running_v:c,rested:rest};
 el('sample').textContent=sample?'Пример расчёта':'По введённым показаниям';
 el('out').hidden=false;el('print').disabled=false;el('encrypt').disabled=busy;
 el('drop').textContent=volts(a-b);el('rise').textContent=(c>a?'+':'')+volts(c-a);
 document.querySelectorAll('.bar').forEach((bar,i)=>{bar.style.height=(v[i]*5.5)+'%';bar.firstChild.textContent=volts(v[i])});
 el('charge').textContent=!rest?'Для оценки заряда нужен замер в покое без нагрузки.':a<12.4?'Напряжение покоя ниже 12,4 В. Проверьте заряд АКБ.':'Напряжение покоя не ниже ориентира 12,4 В. Для оценки износа нужен отдельный тест.';
 el('running').textContent=c>a?'После запуска напряжение выросло. Норму зарядки уточните по документации автомобиля.':'После запуска напряжение не выросло. Проверьте режим зарядки автомобиля.';
}
el('inputs').oninput=()=>{sample=false;invalidate()};
el('inputs').onsubmit=e=>{e.preventDefault();calculate()};
el('example').onclick=()=>{fields.forEach((f,i)=>f.value=['12,30','9,10','14,20'][i]);el('rest').checked=true;sample=true;calculate()};
el('reset').onclick=()=>{el('inputs').reset();el('phrase').value='';sample=false;invalidate();fields[0].focus()};
el('print').onclick=()=>window.print();
el('example').click();
async function openDB(){
 const [{PGlite},{pgcrypto}]=await Promise.all([import('./pg/index.js'),import('./pg/contrib/pgcrypto.js')]);
 const db=new PGlite({extensions:{pgcrypto}});
 await db.exec('CREATE EXTENSION pgcrypto; CREATE TEMP TABLE measurements(id integer PRIMARY KEY, payload bytea NOT NULL)');
 return db;
}
async function run(write){
 const key=el('phrase').value, status=el('status'), data=record;
 el('decoded').textContent='';
 if(key.trim().length<8){status.textContent='Введите учебную фразу из 8 или более символов.';return}
 if(busy||write&&!data)return;
 busy=true;el('phrase').value='';el('decrypt').disabled=el('encrypt').disabled=true;
 status.textContent=dbPromise?'Выполняется запрос…':'Загрузка PostgreSQL в браузер (около 16 МБ)…';
 let db;
 try{
 db=await(dbPromise??=openDB());
 if(write){
 const result=await db.query("INSERT INTO measurements VALUES (1,pgp_sym_encrypt($1::text,$2::text,'cipher-algo=aes256')) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload RETURNING encode(payload,'hex') AS hex,octet_length(payload) AS bytes",[JSON.stringify(data),key]);
 saved=true;el('cipher').textContent='payload · bytea · '+result.rows[0].bytes+' байт · HEX\n'+result.rows[0].hex;
 status.textContent='Запись сохранена. Повторите фразу и нажмите «Расшифровать».';
 }else{
 const result=await db.query('SELECT pgp_sym_decrypt(payload,$1::text) AS value FROM measurements WHERE id=1',[key]);
 el('decoded').textContent=JSON.stringify(JSON.parse(result.rows[0].value),null,2);
 status.textContent='Показания восстановлены из PostgreSQL.';
 }
 }catch(e){if(!db)dbPromise=null;
 status.textContent=!db?'Загрузка базы не удалась. Проверьте соединение и повторите в современном браузере.':write?'Не удалось сохранить запись.':'Запись не расшифрована. Проверьте фразу.'}
 finally{busy=false;el('decrypt').disabled=!saved;el('encrypt').disabled=!record}
}
el('encrypt').onclick=()=>run(true);el('decrypt').onclick=()=>run(false);
