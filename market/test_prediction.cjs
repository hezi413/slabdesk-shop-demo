"use strict";
const assert=require("node:assert/strict");
const M=require("../dist/prediction-model.js");
const base=M.defaults;
const stock=[
  {id:"pikachu",cert:"DEMO-10001",grade:"PSA 10",history:[{amount:18000}]},
  {id:"abc",cert:"004",grade:"PSA 10",history:[{amount:1}]}
];
const filtered=M.boards(stock,{...base,min:30,cap:80,budget:150,interests:["pikachu"],grades:["raw"]},30);
assert.deepEqual(filtered.buys.map(c=>c.price),[72]);
assert.equal(filtered.owned.length,1);
assert.equal(filtered.owned[0].action,"hold");
assert.deepEqual(M.boards(stock,{...base,budget:10},30).buys,[]);
assert.deepEqual(M.boards(stock,{...base,interests:["mewtwo"],grades:["raw"]},30).buys,[]);
assert.equal(M.boards([],base,30).owned.length,0);
assert.equal(M.boards(stock,{...base,style:"quick"},30).owned[0].action,"profit");
assert.equal(M.boards(stock,{...base,goal:"collect"},30).owned[0].action,"keep");
assert.equal(M.boards(stock,{...base,style:"ride"},30).owned[0].target,filtered.owned[0].target);
const horizon=days=>M.boards(stock,base,days).owned[0].effects;
assert.ok(horizon(7).event>horizon(90).event);
assert.ok(horizon(90).scarcity>horizon(7).scarcity);
assert.deepEqual(M.boards(stock,{...base,goal:"collect"},30).owned[0].effects,horizon(30));
for(const days of [7,30,90])for(const budget of [30,72,3000,25000]){
  for(const type of ["player","shop"]){
    const p={...base,budget,cap:15000,type};
    const {buys,owned}=M.boards(stock,p,days);
    for(const c of [...buys,...owned]){
      assert.deepEqual(Object.keys(c.effects),["scarcity","appeal","demand","event"]);
      const sum=Object.values(c.effects).reduce((x,y)=>x+y,0);
      assert.ok(Math.abs(c.baseline+sum-c.change)<1e-8);
      assert.ok(Math.abs(c.price*(1+c.change/100)-c.target)<.0051);
      assert.ok(c.low<c.target&&c.target<c.high);
      assert.equal(c.history.at(-1),c.price);
      assert.equal(c.volumes.slice(-7).reduce((a,b)=>a+b,0),c.volume);
      assert.ok(c.volumes.every(v=>v>=0));
    }
    for(const mode of ["fit","growth","cautious"]){
      const orders=M.allocation(buys,p,mode);
      assert.ok(orders.every(o=>o.qty>0&&Number.isInteger(o.qty)&&(type==="shop"||o.qty===1)));
      assert.ok(orders.reduce((sum,o)=>sum+o.qty*o.card.price,0)<=budget*({fit:.8,growth:1,cautious:.5}[mode]));
    }
  }
}
const ref={fresh:true,summary:{current:200,age_days:1,change:8,previous_date:"2026-12-01",current_date:"2026-12-12"},hkd:200};
assert.equal(M.review(null,100,base),"missing");
assert.equal(M.review(ref,100,base),"profit");
assert.equal(M.review(ref,100,{...base,goal:"collect"}),"keep");
assert.equal(M.review(ref,null,base),"cost");
assert.equal(M.review({...ref,hkd:null},100,base),"fx");
assert.equal(M.review({...ref,fresh:false},100,base),"old");
assert.equal(M.review({...ref,summary:{...ref.summary,previous_date:"2026-10-01"}},100,base),"thin");
assert.equal(M.review({...ref,summary:{...ref.summary,age_days:30}},100,base),"old");
console.log("Prediction filters, portfolio limits, sale checks and data separation passed.");
