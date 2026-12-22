import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
const base=process.env.TEST_BASE_URL || 'http://localhost:3000/api';
async function request(path,{cookie,body,method}={}) {
  const response=await fetch(base+path,{method:method || (body ? 'POST':'GET'),
    headers:{...(cookie?{cookie}:{}),...(body?{'content-type':'application/json'}:{})},
    body:body?JSON.stringify(body):undefined});
  return {status:response.status, data:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]};
}
async function login(login) {
  const r=await request('/auth/login',{body:{login,password:'Demo12345!'}});
  assert.equal(r.status,200);
  return r.cookie;
}
test('Без входа реестр недоступен',async()=>assert.equal((await request('/patients')).status,401));
test('Регистратор не имеет доступа к передаче смены',async()=>{
  assert.equal((await request('/handoff',{cookie:await login('registrar')})).status,403);
});
test('Руководитель видит сводку и не видит карточки',async()=>{
  const cookie=await login('manager');
  assert.equal((await request('/dashboard',{cookie})).status,200);
  assert.equal((await request('/patients',{cookie})).status,403);
});
test('Врач получает список коек и пункты сверки',async()=>{
  const cookie=await login('doctor');
  for(const path of ['/beds','/handoff']){
    const r=await request(path,{cookie});
    assert.equal(r.status,200);assert.ok(Array.isArray(r.data));
  }
});
test('Учебный сценарий проходит от обращения до выписки',async()=>{
  const registrar=await login('registrar'), doctor=await login('doctor');
  const run=randomUUID();
  const created=await request('/training',{cookie:registrar,body:{run}});
  assert.equal(created.status,200);
  const patientId=created.data.id;
  const beds=await request('/beds',{cookie:doctor});
  const bed=beds.data.find(b=>!b.patient);
  assert.ok(bed,'Нужно свободное место');
  const now=new Date(), day=now.toISOString().slice(0,10);
  const encounter=await request('/encounters',{cookie:registrar,body:{patientId,departmentId:bed.departmentId,date:now.toISOString(),type:'INPATIENT'}});
  assert.equal(encounter.status,201);
  const id=encounter.data.id;
  const stay=await request('/encounters/'+id+'/hospitalization',{cookie:doctor,body:{departmentId:bed.departmentId,bedId:bed.id,admissionDate:day}});
  assert.equal(stay.status,201);
  const discharge=await request('/hospitalizations/'+stay.data.id+'/discharge',{cookie:doctor,body:{dischargeDate:day}});
  assert.equal(discharge.status,200);
  assert.equal((await request('/encounters/'+id+'/close',{cookie:doctor,body:{resultSummary:'Учебный сценарий завершён'}})).status,200);
  const progress=await request('/training/'+run,{cookie:doctor});
  assert.deepEqual(progress.data.steps,[true,true,true,true]);
});
test('Администратор получает журнал',async()=>{
  const r=await request('/audit',{cookie:await login('admin')});
  assert.equal(r.status,200);assert.ok(Array.isArray(r.data));
});
