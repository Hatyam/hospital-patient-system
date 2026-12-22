import test from 'node:test';
import assert from 'node:assert/strict';
import {timeline} from '../public/visit-summary.js';
const helpers = {
  name: p => p?.name || '',
  date: d => d.slice(0,10),
  labels: {OPEN:'Открыто', OUTPATIENT:'Амбулаторное', INPATIENT:'Стационарное', EXAM:'Осмотр'}
};
const encounter = {id:1,date:'2026-01-01',type:'INPATIENT',status:'OPEN',
  department:{name:'Терапия'},registeredBy:{name:'Регистратор'},records:[]};
test('U01 Пустая история не содержит событий',()=>assert.deepEqual(timeline({encounters:[]},helpers),[]));
test('U02 Обращение сохраняет подразделение и автора',()=>{
  const [event]=timeline({encounters:[encounter]},helpers);
  assert.equal(event.department,'Терапия');
  assert.equal(event.lines[0][1],'Регистратор');
  assert.equal(event.encounterId,1);
});
test('U03 Осмотр включается в историю',()=>{
  const events=timeline({encounters:[{...encounter,records:[{id:2,date:'2026-01-03',type:'EXAM',author:{name:'Врач'},content:'Осмотр'}]}]},helpers);
  assert.equal(events[0].key,'rec-2');
  assert.equal(events[0].lines[0][1],'Врач');
});
test('U04 Поступление и выписка упорядочены по дате',()=>{
  const stay={id:3,department:{name:'Стационар'},admissionDate:'2026-01-02',dischargeDate:'2026-01-04'};
  const events=timeline({encounters:[{...encounter,hospitalization:stay}]},helpers);
  assert.deepEqual(events.map(e=>e.key),['out-3','in-3','enc-1']);
});
test('U05 Активная госпитализация не создаёт выписку',()=>{
  const stay={id:3,department:{name:'Стационар'},admissionDate:'2026-01-02'};
  assert.equal(timeline({encounters:[{...encounter,hospitalization:stay}]},helpers).length,2);
});
test('U06 Все поля обращения и пустой список записей', () => {
  const item = {...encounter, records: undefined, responsibleDoctor: {name:'Алексеев'}, resultSummary:'Выписан'};
  const [event] = timeline({encounters:[item]},helpers);
  assert.deepEqual(event,{
    encounterId:1, department:'Терапия', key:'enc-1', date:item.date,
    type:'Обращение',title:'Стационарное обращение',
    lines:[['Зарегистрировал','Регистратор'],['Ответственный врач','Алексеев'],
      ['Текущий статус','Открыто'],['Итог обращения','Выписан']]
  });
});
test('U07 Источник и содержание каждой медицинской записи', () => {
  const record={id:9,date:'2026-03-15',type:'EXAM',author:{name:'Орлов'},
    content:'Осмотр',diagnosis:'Демо',recommendations:'Контроль'};
  const [event]=timeline({encounters:[{...encounter,records:[record]}]},helpers);
  assert.deepEqual(event,{encounterId:1,department:'Терапия',key:'rec-9',date:record.date,
    type:'Осмотр',title:'Осмотр',lines:[['Автор','Орлов'],['Запись','Осмотр'],
      ['Диагноз','Демо'],['Рекомендации','Контроль']]});
});
test('U08 Источник и поля поступления и выписки', () => {
  const stay={id:4,department:{name:'Корпус Б'},doctor:{name:'Титов'},room:'10',ward:'2',
    admissionDate:'2026-02-02',dischargeDate:'2026-02-05'};
  const [out,arrival]=timeline({encounters:[{...encounter,hospitalization:stay}]},helpers);
  assert.deepEqual(arrival,{encounterId:1,department:'Корпус Б',key:'in-4',date:stay.admissionDate,
    type:'Госпитализация',title:'Поступление в стационар',lines:[['Лечащий врач','Титов'],['Корпус','2'],['Палата','10']]});
  assert.deepEqual(out,{encounterId:1,department:'Корпус Б',key:'out-4',date:stay.dischargeDate,
    type:'Выписка',title:'Выписка из стационара',lines:[['Лечащий врач','Титов'],['Дата поступления','2026-02-02']]});
});
test('U09 Общая хронология нескольких обращений', () => {
  const later={...encounter,id:2,date:'2026-04-04',records:[{id:7,date:'2026-04-05',type:'EXAM'}]};
  const rows=timeline({encounters:[encounter,later]},helpers);
  assert.deepEqual(rows.map(e=>[e.key,e.encounterId]),[['rec-7',2],['enc-2',2],['enc-1',1]]);
});
