import {before, test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';

const base = process.env.TEST_BASE_URL || 'http://127.0.0.1:3106/api';
let doctor, registrar;
const day = '2026-01-15';
async function http(path, cookie, body) {
  const r = await fetch(base + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {'Content-Type':'application/json', ...(cookie ? {cookie} : {})},
    body: JSON.stringify(body)
  });
  return {status:r.status, value:await r.json(), cookie:r.headers.get('set-cookie')?.split(';')[0]};
}
async function account(login) {
  const r=await http('/auth/login',null,{login,password:'Demo12345!'});
  assert.equal(r.status,200);
  return r.cookie;
}
before(async()=>{doctor=await account('doctor'); registrar=await account('registrar');});
async function activeStay() {
  const patient=await http('/training',registrar,{run:randomUUID()});
  assert.equal(patient.status,200);
  const beds=await http('/beds',doctor);
  const bed=beds.value.find(b=>!b.patient);
  assert.ok(bed,'Для сценария нужна свободная койка');
  const enc=await http('/encounters',registrar,{patientId:patient.value.id,
    departmentId:bed.departmentId,date:day+'T12:00:00Z',type:'INPATIENT'});
  assert.equal(enc.status,201);
  const stay=await http('/encounters/'+enc.value.id+'/hospitalization',doctor,
    {departmentId:bed.departmentId,bedId:bed.id,admissionDate:day});
  assert.equal(stay.status,201);
  return stay.value;
}
const discharge=(id,date,who=doctor)=>http('/hospitalizations/'+id+'/discharge',who,{dischargeDate:date});
for(const [title,who,status] of [['D01 Без сессии',()=>null,401],['D02 Роль регистратора',()=>registrar,403]]) {
  test(title,async()=>assert.equal((await discharge(1,day,who())).status,status));
}
for(const [title,id,date,status] of [
  ['D03 Невозможная дата',1,'2026-02-30',400],['D04 Поле даты отсутствует',1,undefined,400],
  ['D05 Идентификатор вне диапазона',0,day,400],['D06 Госпитализация отсутствует',2147483647,day,404]
]) test(title,async()=>assert.equal((await discharge(id,date)).status,status));
test('D07 Ранняя дата отклонена, место остаётся занятым',async()=>{
  const stay=await activeStay();
  try {
    assert.equal((await discharge(stay.id,'2026-01-14')).status,409);
    const beds=await http('/beds',doctor);
    assert.ok(beds.value.find(b=>b.id===stay.bedId).patient);
  } finally {assert.equal((await discharge(stay.id,day)).status,200);}
});
test('D08 Выписка в день поступления освобождает место',async()=>{
  const stay=await activeStay(), result=await discharge(stay.id,day);
  assert.equal(result.status,200); assert.equal(result.value.status,'DISCHARGED');
  assert.equal(result.value.dischargeDate.slice(0,10),day);
  const beds=await http('/beds',doctor);
  assert.equal(beds.value.find(b=>b.id===stay.bedId).patient,null);
});
test('D09 Выписка позднее поступления и отказ при повторе',async()=>{
  const stay=await activeStay();
  const r=await discharge(stay.id,'2026-01-16');
  assert.equal(r.status,200);assert.equal(r.value.dischargeDate.slice(0,10),'2026-01-16');
  assert.equal((await discharge(stay.id,'2026-01-17')).status,409);
});
test('D10 Два одновременных запроса дают один переход',async()=>{
  const stay=await activeStay();
  const attempts=await Promise.all([discharge(stay.id,day),discharge(stay.id,day)]);
  assert.deepEqual(attempts.map(r=>r.status).sort(),[200,409]);
});
