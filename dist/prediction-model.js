"use strict";
// Illustrative scenarios only. These fixtures never enter inventory or the sale feed.
const PredictionModel = (() => {
  const defaults={type:"player",budget:10000,min:0,cap:3500,goal:"profit",style:"balanced",interests:[],grades:[],keywords:""};
  // Artwork key, grade, HKD, 30-day move, last week's sales, volume change,
  // change in active listings, daily noise. Prices and volumes are synthetic.
  const opportunities = [
    ["charizard","PSA 8",2680,13,84,39,-19,2.4],
    ["pikachu","PSA 9",1350,9,114,27,-12,1.9],
    ["mewtwo","PSA 8",680,6,63,24,-16,1.5],
    ["blastoise","PSA 9",3250,8,37,19,-7,2.8],
    ["venus","PSA 9",48,5,98,17,-8,1.7],
    ["charizard","PSA 9",12800,17,28,51,-22,3.5],
    ["mewtwo","PSA 9",5600,7,42,32,-8,1.7],
    ["blastoise","PSA 8",810,3,27,8,4,1.2],
    ["venus","NM",18,4,82,12,-7,1.3],
    ["venus","LP",12,2,35,9,-3,1.6],
    ["pikachu","LP",72,7,54,19,-10,2.6],
    ["charizard","NM",620,10,42,-38,32,3.7]
  ];
  // Demo cost, movement, volume, volume change, listings, noise.
  const positions = {
    pikachu:[16600,8,95,14,-9,1.9], charizard:[9300000,5,14,-13,10,2.1],
    blastoise:[990000,-13,29,-37,21,2.7], mewtwo:[714000,-4,37,-29,13,2],
    venus:[53,4,110,12,-6,1.2]
  };
  const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
  const cents=x=>Math.round(x*100)/100;
  const limit=p=>Math.min(p.budget,p.cap);
  const hurdle=p=>p.style==="quick"?0:p.style==="ride"?25:12;
  function simulate(id,art,grade,price,move,volume,demand,supply,noise,cost=null){
    let seed=Array.from(id).reduce((x,ch)=>x*31+ch.charCodeAt(0)>>>0,23);
    const rand=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
    const history=[],volumes=[];
    for(let i=0;i<=30;i++){
      const t=i/30;
      const wobble=(Math.sin(t*15)+.65*Math.sin(t*31)+1.4*(rand()-.5))*noise;
      history.push(cents(price*(1+(move*(t-1)/(100+move))+wobble*Math.sin(t*Math.PI)/100)));
      volumes.push(Math.max(1,Math.round(volume/7*(.6+rand()*.8)/(i<24?1+demand/100:1))));
    }
    // The final two weeks agree with the displayed sample counts.
    for(const [start,total] of [[17,Math.round(volume/(1+demand/100))],[24,volume]]){
      const sum=volumes.slice(start,start+7).reduce((a,b)=>a+b,0);
      let assigned=0;
      for(let i=start;i<start+6;i++){
        volumes[i]=Math.round(volumes[i]*total/sum);
        assigned+=volumes[i];
      }
      volumes[start+6]=total-assigned;
    }
    const change=history.slice(1).map((v,i)=>(v/history[i]-1)*100);
    const avg=change.reduce((a,b)=>a+b,0)/change.length;
    const volatility=Math.sqrt(change.reduce((s,v)=>s+(v-avg)**2,0)/change.length);
    return {id,art,grade,price,cost,history,volumes,move,volume,demand:Math.round((volume/Math.round(volume/(1+demand/100))-1)*100),supply,volatility};
  }
  const pool=opportunities.map((row,i)=>simulate("buy"+i,...row));
  function holdings(stock){
    return stock.flatMap(c=>{
      if(!Object.hasOwn(positions,c.id)||!c.cert?.startsWith("DEMO-")||c.grade!=="PSA 10")return [];
      const price=c.history.at(-1)?.amount;
      if(!(price>0))return [];
      const [cost,...signals]=positions[c.id];
      return [simulate("held-"+c.id,c.id,c.grade,price,...signals,cost)];
    });
  }
  // Hypothetical scenario inputs, not claims about print runs, artists or events.
  // Each signed value represents a percentage-point assumption at 30 days.
  const scenarios={
    charizard:{issue:"retired",scarcity:1.1,character:1,artist:.4,play:0,collect:.9,event:"cooling",shock:-.8},
    pikachu:{issue:"promo",scarcity:.7,character:.9,artist:.6,play:0,collect:.7,event:"collab",shock:1.3},
    blastoise:{issue:"retired",scarcity:.8,character:.6,artist:0,play:0,collect:.4,event:"cooling",shock:-1.1},
    mewtwo:{issue:"retired",scarcity:.6,character:.5,artist:.2,play:0,collect:.3,event:"none",shock:0},
    venus:{issue:"abundant",scarcity:-.6,character:-.4,artist:0,play:0,collect:.1,event:"none",shock:0}
  };
  const tenth=x=>Math.round(x*10)/10;
  function drivers(c,days){
    const s=scenarios[c.art];
    const raw=!c.grade.startsWith("PSA");
    const quality=({"PSA 10":1.4,"PSA 9":1.1,"PSA 8":.9,NM:.8,LP:.55})[c.grade];
    const long=({7:.4,30:1,90:1.6})[days];
    const short=({7:1.5,30:1,90:.25})[days];
    // Fixed demo cards are mostly graded. Play demand only enters raw scenarios.
    const play=raw&&c.art==="venus" ? (c.grade==="NM" ? .8 : -.4) : s.play;
    const effects={
      scarcity:tenth(s.scarcity*quality*long),
      appeal:tenth((s.character+s.artist)*long),
      demand:tenth(play*short+s.collect*quality*long),
      event:tenth(s.shock*short)
    };
    return {inputs:{...s,play},effects,adjustment:tenth(Object.values(effects).reduce((a,b)=>a+b,0))};
  }
  // No user preferences enter the market scenario.
  function project(c,days){
    const recent=100*(c.price/c.history[23]-1);
    const momentum=days===7?recent*1.6:c.move;
    const trend=.38*momentum+.13*c.demand-.16*c.supply;
    const factor=({7:.48,30:1,90:1.38})[days];
    const baseline=tenth(clamp(trend*factor/(1+c.volatility*.065),-30,30));
    const signals=drivers(c,days);
    const change=tenth(baseline+signals.adjustment);
    const spread=Math.min(35,(3+c.volatility*4+16/Math.sqrt(c.volume))*Math.sqrt(days/30)+Math.abs(change)*.45+Math.abs(signals.effects.event));
    const target=cents(c.price*(1+change/100));
    return {...c,baseline,...signals,change,target,low:cents(target-c.price*spread/100),high:cents(target+c.price*spread/100),
      gain:c.cost==null?null:(c.price/c.cost-1)*100};
  }
  function sell(p,gain,change){
    if(p.goal==="collect")return "keep";
    if(gain>hurdle(p) || (gain>0&&change<0))return "profit";
    if(change<=(p.style==="ride"?-9:-5))return "reduce";
    if(p.goal==="turn"&&change<=1)return "turn";
    return "hold";
  }
  const exiting=action=>["profit","reduce","turn"].includes(action);
  function rank(c,p){
    const liquid=Math.log2(c.volume);
    const potential=c.change*(p.style==="ride"?1.4:1);
    const stability=3*c.volatility;
    const velocity=liquid*(p.type==="shop"?2:1);
    if(p.goal==="collect")return -c.supply*.65-stability+liquid*.3+c.effects.scarcity+c.effects.appeal+c.inputs.collect;
    if(p.goal==="turn")return velocity*2+potential*.45-stability;
    return potential+velocity-stability*(p.style==="quick"?1:.4);
  }
  function boards(stock,p,days,keywordMatch=()=>true){
    const buys=pool.map(c=>project(c,days)).filter(c=>c.price>=p.min&&c.price<=limit(p)&&c.change>0
      &&keywordMatch(c)
      &&(!p.interests.length||p.interests.includes(c.art))
      &&(!p.grades.length||p.grades.includes(c.grade.startsWith("PSA")?c.grade:"raw")))
      .sort((a,b)=>rank(b,p)-rank(a,p));
    const owned=holdings(stock).map(c=>{
      const card=project(c,days);
      return {...card,action:sell(p,card.gain,card.change)};
    }).sort((a,b)=>Number(exiting(b.action))-Number(exiting(a.action))||a.change-b.change);
    return {buys,owned};
  }
  function allocation(buys,p,mode){
    const picks=[...buys];
    if(mode==="cautious")picks.sort((a,b)=>a.volatility-b.volatility);
    if(mode==="growth")picks.sort((a,b)=>b.change-a.change);
    const ratio={cautious:.5,fit:.8,growth:1}[mode];
    let remaining=Math.floor(p.budget*ratio*100)/100;
    const orders=[];
    for(const c of picks){
      if(orders.length>=3)break;
      const qty=Math.min(p.type==="shop"&&p.goal!=="collect"?Math.max(1,Math.floor(c.volume*.1)):1,
        Math.floor(remaining/c.price));
      if(qty<1)continue;
      remaining=cents(remaining-c.price*qty);
      orders.push({card:c,qty});
    }
    return orders;
  }
  // Actual inventory uses observed sales only, never simulated projections.
  function review(ref,cost,p){
    const s=ref?.summary;
    if(!(s?.current>0))return "missing";
    if(!ref.fresh||s.age_days==null||s.age_days>14)return "old";
    if(!(ref.hkd>0))return "fx";
    if(!(cost>0))return "cost";
    const gap=Date.parse(s.current_date)-Date.parse(s.previous_date);
    if(!Number.isFinite(s.change)||!(gap>0&&gap<=30*86400000))return "thin";
    return sell(p,(ref.hkd/cost-1)*100,s.change);
  }
  return {defaults,boards,allocation,limit,hurdle,exiting,review};
})();
if(typeof module!=="undefined")module.exports=PredictionModel;
