import test from 'node:test';
import assert from 'node:assert/strict';
import {validateLand,documentQuery,searchLand,contextPiers} from '../src/land-data.js';

const sheet={page:2,sheet:9,date:'2025',ticks:[200,300],webp:'UklGRQA='};
const ref={page:2,box:[0.2,0.1,0.3,0.5]};
const entries=['MCRP-01-02-ML005','MCRP-02-03-ML005','MCRP-02-03-ML005-A','MCRP-02-03-ML(RT)005','60005']
  .map(id=>({id,refs:[ref]}));
const h={piers:[1,2],row:3,areas:[80,null,null,0],date:'2025',work:'Workable',status:'Complete',barangay:'Example'};
const land={source:'Example',register:'Example',sheets:[sheet],entries};
const piers=[{id:'P-1',station:50},{id:'P-2L',station:230},{id:'P-2R',station:230},{id:'P-3',station:300}];

test('document lookup keeps suffixes, other districts and handover IDs separate',()=>{
  assert.deepEqual(searchLand(entries,'ml 005'),entries.slice(0,3));
  assert.deepEqual(searchLand(entries,'MCRP 01-02 ML005'),[entries[0]]);
  assert.deepEqual(searchLand(entries,'ml(rt)005'),[entries[3]]);
  assert.deepEqual(searchLand(entries,'60005'),[entries[4]]);
  assert.deepEqual(searchLand(entries,'60005','mcrp'),[]);
  assert.equal(documentQuery('60005',entries,[]),true);
  assert.equal(documentQuery('60005',entries,[{handle:'60005'}]),false);
  assert.equal(documentQuery('50000',entries,[]),false);
});

test('work dates, PTE and older records do not constitute a PDF handover',()=>{
  const a={id:'60001',update:{work:'blocked',transfer:'2026-10-01'}};
  const b={id:'60002',handover:h,update:{work:'2026-09-01',transfer:'pending'}};
  const c={id:'60003',update:{reason:'PTE received'}};
  const items=[a,b,c,{id:'60004',handover:{...h,status:'Completed'}}];
  for(const [scope,expected] of [['ready',b],['pending',b],['delivered',a],['blocked',a],['register',items[3]]])
    assert.deepEqual(searchLand(items,'',scope),[expected]);
});
test('sheet context, verified reference pier and register range use distinct sources',()=>{
  assert.deepEqual(contextPiers({},ref,sheet,piers),piers.slice(1));
  assert.deepEqual(contextPiers({},{...ref,near:'P-1'},sheet,piers),[piers[0]]);
  assert.deepEqual(contextPiers({handover:h},null,null,piers),piers.slice(0,3));
});
test('validate optional documents, missing amounts and invalid source links',()=>{
  const valid={...land,entries:[...entries,{id:'60005-C',refs:[],handover:h}]};
  validateLand(JSON.parse(JSON.stringify(valid)));
  for(const invalid of [{...ref,page:4},{...ref,near:'P-1'},{...ref,box:[0,0,1,2]}]){
    assert.throws(()=>validateLand({...land,entries:[{id:'60002',refs:[invalid]}]}));
  }
  assert.throws(()=>validateLand({...land,entries:[entries[0],entries[0]]}));
  assert.throws(()=>validateLand({...land,entries:[{...entries[0],handover:h}]}));
});
