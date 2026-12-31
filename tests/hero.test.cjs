const {test}=require('node:test');const assert=require('node:assert/strict');
const {rotation}=require('../static/catalog/hero.js');
const run=(tick,times)=>{for(let i=0;i<times;i++)tick();};
test('slides advance after their own duration, report progress, pause and cancel on navigation',()=>{
 let tick,cancelled=false,last,part;const model=rotation(3,(index,paused)=>last={index,paused},{schedule:fn=>(tick=fn,22),cancel:id=>{assert.equal(id,22);cancelled=true;},duration:i=>i===1?2000:1000,progress:p=>part=p});
 run(tick,4);assert.equal(last,undefined);assert.equal(part,.8);tick();assert.equal(last.index,1);assert.equal(part,0);
 run(tick,9);assert.equal(last.index,1);tick();assert.equal(last.index,2);
 model.toggle();run(tick,20);assert.deepEqual(last,{index:2,paused:true});model.toggle();run(tick,5);assert.equal(last.index,0);
 model.step(-1);assert.equal(last.index,2);model.dispose();run(tick,20);assert.equal(cancelled,true);assert.equal(last.index,2);
});
test('hidden tabs, open details and reduced motion do not auto-advance',()=>{
 let tick,blocked=true,calls=0;const model=rotation(4,()=>calls++,{schedule:fn=>(tick=fn,1),cancel:()=>{},blocked:()=>blocked,paused:true,duration:()=>200});
 tick();assert.equal(calls,0);model.toggle();const count=calls;tick();assert.equal(calls,count);
 blocked=false;tick();assert.equal(calls,count+1);model.dispose();
});
