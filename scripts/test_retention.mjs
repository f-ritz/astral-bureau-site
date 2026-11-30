import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=dirname(dirname(fileURLToPath(import.meta.url)));
const source=readFileSync(join(root,'scripts/retention-cleanup.gs'),'utf8');
const fileId='REPORTFILE123456789012345678901234';
const folderId='REPORTFOLDER123456789012345678901';
const now=new Date('2026-11-29T15:00:00Z');
const orderHeaders=[
  'Order ID','Stripe Checkout Session ID','Payment status','Paid at',
  'Product code','Product / reading','Amount USD','Client name','Client email',
  'Intake status','Intake complete at','SLA (business days)',
  'Delivery deadline','Business days left','Queue flag','Fulfillment status',
  'Delivered at','Birth date','Birth time (optional)','Birth time certainty',
  'Birth city','Birth country','Areas of focus','Client context / questions',
  'Intake response ID','Intake submitted at','Terms accepted',
  'Report Drive URL','Stripe Payment Intent ID','Assigned to','Internal notes'
];
const intakeHeaders=[
  'Order ID','Intake token','Form response ID','Submitted at','Name',
  'Preferred name','Email','Birth date','Birth time','Birth time certainty',
  'Birth city','Birth country','Areas of focus',
  'Additional context / questions','Terms/privacy acknowledgment',
  'Matched to paid order?','Processed at','Processing notes'
];
const due=new Array(31).fill('');
Object.assign(due,{
  0:'AB-TEST-DUE',1:'cs_test_example',2:'Paid',4:'OUTLOOK-28',6:28,
  7:'Confidential Customer',8:'client@example.invalid',9:'Complete',
  15:'Delivered',16:new Date('2025-11-20T00:00:00Z'),
  17:new Date('2000-01-01'),23:'Private question',24:'RESP-123',
  26:'Yes',27:'https://drive.google.com/file/d/'+fileId+'/view',
  28:'pi_test_keep',30:'Internal PII'
});
const upcoming=due.slice();
upcoming[0]='AB-TEST-NOTDUE';
upcoming[16]=new Date('2026-10-01T00:00:00Z');
const demo=due.slice();
demo[0]='DEMO-01';
demo[2]='Sandbox test';
demo[16]=new Date('2024-01-01T00:00:00Z');
const ordersData=[orderHeaders,due,upcoming,demo];
const intakeDue=['AB-TEST-DUE', ...new Array(17).fill('Private details')];
const intakeNotDue=['AB-TEST-NOTDUE', ...new Array(17).fill('Private details')];
const intakeData=[intakeHeaders,intakeDue,intakeNotDue];

class MockRange {
  constructor(table,row,col,nr,nc){
    this.table=table;this.row=row-1;this.col=col-1;this.nr=nr;this.nc=nc;
  }
  getValues(){
    return Array.from({length:this.nr},(_,i)=>
      Array.from({length:this.nc},(_,j)=>this.table.data[this.row+i]?.[this.col+j]??''));
  }
  getRichTextValue(){ return {getLinkUrl:()=>null}; }
  clearContent(){
    for(let i=0;i<this.nr;i++)for(let j=0;j<this.nc;j++){
      this.table.data[this.row+i][this.col+j]='';
    }
    return this;
  }
  setValue(x){this.table.data[this.row][this.col]=x;return this;}
}
class MockTable {
  constructor(data){this.data=data;}
  getLastRow(){return this.data.length;}
  getRange(row,col,nr=1,nc=1){return new MockRange(this,row,col,nr,nc);}
}
const o=new MockTable(ordersData), i=new MockTable(intakeData);
const p=new Map([['ASTRAL_RETENTION_ENABLED','true'],['ASTRAL_REPORT_FOLDER_ID',folderId]]);
const props={
  getProperty:k=>p.get(k)||null,
  setProperty:(k,v)=>p.set(k,v),
  deleteProperty:k=>p.delete(k)
};
let deleteCount=0;
const context=vm.createContext({
  URL, Date, Map, console,
  SpreadsheetApp:{
    openById: id=>{
      assert.equal(id,'1_zaCCwjYoFX_bCvO7Tw7iipkrygwP0F2jykl_un2KaI');
      return {getSheetByName: name=>name==='Order Records'?o:name==='Intake Responses'?i:null};
    }
  },
  LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock:()=>{}})},
  PropertiesService:{getScriptProperties:()=>props},
  Drive:{Files:{
    get:(id)=>{
      assert.equal(id,fileId);
      return {mimeType:'application/pdf',parents:[folderId]};
    },
    remove:id=>{assert.equal(id,fileId);deleteCount++;}
  }},
  ScriptApp:{getProjectTriggers:()=>[],newTrigger:()=>({
    timeBased(){return this;}, everyDays(){return this;},
    atHour(){return this;},inTimezone(){return this;},create(){}
  })}
});
vm.runInContext(source,context);
const run=(name,...args)=>vm.runInContext(name,context)(...args);

const preview=run('previewRetentionCleanup');
assert.equal(preview.eligible,1);
assert.equal(preview.purged,0);
assert.equal(deleteCount,0);
assert.equal(o.data[1][7],'Confidential Customer');

p.set('ASTRAL_RETENTION_ENABLED','false');
assert.throws(()=>run('runRetentionCleanup'),/not been enabled/);
p.set('ASTRAL_RETENTION_ENABLED','true');

const result=run('retentionSweep_',false,now);
assert.equal(result.eligible,1);
assert.equal(result.purged,1);
assert.equal(result.errors,0);
assert.equal(deleteCount,1);
assert.equal(o.data[1][7],'');
assert.equal(o.data[1][8],'');
assert.equal(o.data[1][17],'');
assert.equal(o.data[1][23],'');
assert.equal(o.data[1][27],'');
assert.equal(o.data[1][28],'pi_test_keep','Preserve payment intent');
assert.equal(o.data[1][0],'AB-TEST-DUE','Preserve financial order ID');
assert.equal(o.data[1][6],28,'Preserve financial amount');
assert.equal(o.data[1][26],'Yes','Preserve terms acceptance');
assert.equal(i.data[1][4],'');
assert.equal(i.data[1][0],'AB-TEST-DUE');
assert.equal(o.data[2][7],'Confidential Customer','Too recent must survive');
assert.equal(o.data[3][7],'Confidential Customer','Demo must survive');
const repeat=run('retentionSweep_',false,now);
assert.equal(repeat.purged,0);
assert.equal(deleteCount,1,'File must not be deleted twice');

assert.throws(()=>run('retentionReportId_','https://evil.example/file/d/'+fileId+'/view'),/does not point/);
assert.equal(run('retentionReportId_','https://drive.google.com/file/d/'+fileId+'/view'),fileId);
console.log('PASS: privacy retention preview, paid/delivered guard, report deletion, PII clearing, and replay safety');
