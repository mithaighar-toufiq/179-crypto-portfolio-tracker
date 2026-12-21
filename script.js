"use strict";
/* CoinLedger — #179 Crypto Portfolio Tracker (Advanced)
   SIMULATION ONLY: coin names are familiar, but every price is generated
   by a random-walk simulation in the browser (INR). Nothing is live,
   no wallet is connected, and nothing here is investment advice. */

function esc(s){return String(s).replace(/[&<>"']/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];});}
function $(id){return document.getElementById(id);}
function rng(seed){var s=seed>>>0;return function(){s=(s*1664525+1013904223)>>>0;return s/4294967296;};}
function inr(n){
  var dp=Math.abs(n)>=10000?0:2;
  return "₹"+Number(n).toLocaleString("en-IN",{minimumFractionDigits:dp,maximumFractionDigits:dp});
}
function pct(n){return (n>=0?"+":"")+n.toFixed(2)+"%";}
function fmtQty(q){return Number(q).toLocaleString("en-IN",{maximumFractionDigits:8});}

/* Familiar coin names, SIMULATED INR prices (starting points only —
   the tick engine moves them randomly from here). */
var COIN_DEFS=[
 {symbol:"BTC",name:"Bitcoin",base:7240000,seed:301,color:"#e8b64c"},
 {symbol:"ETH",name:"Ethereum",base:268000,seed:302,color:"#8fa8d8"},
 {symbol:"SOL",name:"Solana",base:14200,seed:303,color:"#2ec4b6"},
 {symbol:"XRP",name:"XRP",base:212,seed:304,color:"#b8c4cc"},
 {symbol:"ADA",name:"Cardano",base:78.5,seed:305,color:"#5ea8e8"},
 {symbol:"DOGE",name:"Dogecoin",base:28.4,seed:306,color:"#d8c27a"},
 {symbol:"LTC",name:"Litecoin",base:8450,seed:307,color:"#9db8d8"},
 {symbol:"LINK",name:"Chainlink",base:1640,seed:308,color:"#6f9fe8"},
 {symbol:"DOT",name:"Polkadot",base:512,seed:309,color:"#e87aa8"},
 {symbol:"AVAX",name:"Avalanche",base:2890,seed:310,color:"#ef7d6b"},
 {symbol:"NEAR",name:"NEAR Protocol",base:438,seed:311,color:"#3fce8b"},
 {symbol:"POL",name:"Polygon",base:41.6,seed:312,color:"#b48fd8"}
];
var coins={};
COIN_DEFS.forEach(function(d){
  var r=rng(d.seed);
  var prev=d.base*(0.96+r()*0.08);
  var hist=[],p=d.base*(0.78+r()*0.35);
  for(var i=0;i<90;i++){p=Math.max(d.base*0.05,p*(1+(r()-0.487)*0.03));hist.push(p);}
  var ratio=d.base/hist[hist.length-1];
  hist=hist.map(function(v){return v*ratio;});
  hist[hist.length-1]=d.base;
  coins[d.symbol]={symbol:d.symbol,name:d.name,color:d.color,seed:d.seed,
    price:d.base,prevClose:prev,history:hist,lastDir:0};
});
function changePct(c){return c.prevClose?((c.price-c.prevClose)/c.prevClose*100):0;}

/* ---------- state + persistence ---------- */
var LS_KEY="coinledger179.v1";
var state={holdings:[],watchlist:[],alerts:[],selected:"BTC"};
var nextId=1;
function save(){
  try{
    var prices={};
    Object.keys(coins).forEach(function(s){prices[s]={price:coins[s].price,prevClose:coins[s].prevClose};});
    localStorage.setItem(LS_KEY,JSON.stringify({holdings:state.holdings,watchlist:state.watchlist,
      alerts:state.alerts,selected:state.selected,prices:prices}));
  }catch(e){}
}
function validHolding(h){
  return h&&coins[h.symbol]&&typeof h.qty==="number"&&isFinite(h.qty)&&h.qty>0
    &&typeof h.buyPrice==="number"&&isFinite(h.buyPrice)&&h.buyPrice>0;
}
function load(){
  try{
    var raw=localStorage.getItem(LS_KEY);if(!raw)return;
    var s=JSON.parse(raw);
    if(Array.isArray(s.holdings)){
      state.holdings=s.holdings.filter(validHolding).map(function(h){
        return{id:nextId++,symbol:h.symbol,qty:h.qty,buyPrice:h.buyPrice,
          note:typeof h.note==="string"?h.note.slice(0,60):""};
      });
    }
    if(Array.isArray(s.watchlist))state.watchlist=s.watchlist.filter(function(x){return !!coins[x];});
    if(Array.isArray(s.alerts)){
      state.alerts=s.alerts.filter(function(a){
        return a&&coins[a.symbol]&&(a.dir==="above"||a.dir==="below")
          &&typeof a.price==="number"&&a.price>0;
      }).map(function(a){return{id:nextId++,symbol:a.symbol,dir:a.dir,price:a.price,
        triggered:!!a.triggered,triggeredAt:a.triggeredAt||""};});
    }
    if(coins[s.selected])state.selected=s.selected;
    if(s.prices)Object.keys(s.prices).forEach(function(sym){
      var p=s.prices[sym];
      if(coins[sym]&&p&&p.price>0&&p.prevClose>0){
        coins[sym].price=p.price;coins[sym].prevClose=p.prevClose;
        coins[sym].history.push(p.price);
      }
    });
  }catch(e){}
}

/* ---------- simulation tick engine + alerts ---------- */
var ticking=true,tickCount=0;
var valueHistory=[];
function portfolioTotals(){
  var invested=0,value=0;
  state.holdings.forEach(function(h){
    invested+=h.qty*h.buyPrice;
    value+=h.qty*coins[h.symbol].price;
  });
  return{invested:invested,value:value,pnl:value-invested,
    pnlPct:invested?((value-invested)/invested*100):0};
}
function checkAlerts(){
  var fired=[];
  state.alerts.forEach(function(a){
    if(a.triggered)return;
    var p=coins[a.symbol].price;
    if((a.dir==="above"&&p>=a.price)||(a.dir==="below"&&p<=a.price)){
      a.triggered=true;
      a.triggeredAt=new Date().toLocaleTimeString("en-IN");
      fired.push(a);
    }
  });
  return fired;
}
function tickOnce(rand){
  rand=rand||Math.random;
  tickCount++;
  COIN_DEFS.forEach(function(d){
    var c=coins[d.symbol],old=c.price;
    c.price=Math.max(0.01,c.price*(1+(rand()-0.5)*0.012)); /* random walk, max about 0.6% per tick */
    c.lastDir=c.price>old?1:c.price<old?-1:0;
    c.history.push(c.price);
    if(c.history.length>240)c.history.shift();
  });
  var fired=checkAlerts();
  valueHistory.push(portfolioTotals().value);
  if(valueHistory.length>240)valueHistory.shift();
  return fired;
}

/* ---------- holdings CRUD ---------- */
function addHolding(symbol,qty,buyPrice,note){
  if(!coins[symbol])return{ok:false,error:"Unknown coin."};
  if(!(qty>0)||!isFinite(qty))return{ok:false,error:"Quantity must be a number above zero."};
  if(!(buyPrice>0)||!isFinite(buyPrice))return{ok:false,error:"Buy price must be a number above zero (INR)."};
  var h={id:nextId++,symbol:symbol,qty:qty,buyPrice:buyPrice,note:(note||"").slice(0,60)};
  state.holdings.push(h);save();
  return{ok:true,holding:h,message:"Holding added: "+fmtQty(qty)+" "+symbol+"."};
}
function updateHolding(id,symbol,qty,buyPrice,note){
  var h=null;
  state.holdings.forEach(function(x){if(x.id===id)h=x;});
  if(!h)return{ok:false,error:"Holding not found."};
  if(!coins[symbol])return{ok:false,error:"Unknown coin."};
  if(!(qty>0)||!isFinite(qty))return{ok:false,error:"Quantity must be a number above zero."};
  if(!(buyPrice>0)||!isFinite(buyPrice))return{ok:false,error:"Buy price must be a number above zero (INR)."};
  h.symbol=symbol;h.qty=qty;h.buyPrice=buyPrice;h.note=(note||"").slice(0,60);
  save();
  return{ok:true,holding:h,message:"Holding updated."};
}
function deleteHolding(id){
  var before=state.holdings.length;
  state.holdings=state.holdings.filter(function(h){return h.id!==id;});
  save();
  return state.holdings.length<before;
}
function allocation(){
  var bySymbol={},total=0;
  state.holdings.forEach(function(h){
    var v=h.qty*coins[h.symbol].price;
    bySymbol[h.symbol]=(bySymbol[h.symbol]||0)+v;total+=v;
  });
  return Object.keys(bySymbol).map(function(s){
    return{symbol:s,value:bySymbol[s],share:total?bySymbol[s]/total*100:0,color:coins[s].color};
  }).sort(function(a,b){return b.value-a.value;});
}

/* ---------- export / import ---------- */
function exportJSON(){
  return JSON.stringify({app:"CoinLedger #179",note:"Holdings exported by user. Prices in this app are simulated, not real market data.",
    exportedAt:new Date().toISOString(),
    holdings:state.holdings.map(function(h){return{symbol:h.symbol,qty:h.qty,buyPrice:h.buyPrice,note:h.note};}),
    watchlist:state.watchlist,
    alerts:state.alerts.map(function(a){return{symbol:a.symbol,dir:a.dir,price:a.price};})},null,2);
}
function importJSON(text){
  var data;
  try{data=JSON.parse(text);}catch(e){return{ok:false,error:"That is not valid JSON."};}
  if(!data||!Array.isArray(data.holdings))return{ok:false,error:"JSON must contain a holdings array."};
  var bad=0,clean=[];
  data.holdings.forEach(function(h){
    if(validHolding(h))clean.push({id:nextId++,symbol:h.symbol,qty:h.qty,buyPrice:h.buyPrice,
      note:typeof h.note==="string"?h.note.slice(0,60):""});
    else bad++;
  });
  if(clean.length===0&&data.holdings.length>0)
    return{ok:false,error:"No valid holdings found (unknown coin, or quantity/buy price not above zero). Nothing was changed."};
  state.holdings=clean;
  if(Array.isArray(data.watchlist))state.watchlist=data.watchlist.filter(function(x){return !!coins[x];});
  if(Array.isArray(data.alerts)){
    state.alerts=data.alerts.filter(function(a){
      return a&&coins[a.symbol]&&(a.dir==="above"||a.dir==="below")&&a.price>0;
    }).map(function(a){return{id:nextId++,symbol:a.symbol,dir:a.dir,price:a.price,triggered:false,triggeredAt:""};});
  }
  save();
  return{ok:true,message:"Imported "+clean.length+" holding(s)"+(bad?"; rejected "+bad+" invalid entr"+(bad===1?"y":"ies"):"")+"."};
}

/* ---------- rendering ---------- */
function renderHeader(){
  var t=portfolioTotals();
  $("statValue").textContent=inr(t.value);
  $("statInvested").textContent=inr(t.invested);
  var el=$("statPnl");
  el.textContent=(t.pnl>=0?"+":"-")+inr(Math.abs(t.pnl))+" ("+pct(t.pnlPct)+")";
  el.className=t.pnl>=0?"up":"down";
}
function renderCoinList(){
  var q=$("search").value.trim().toLowerCase(),watchOnly=$("watchOnly").checked;
  var list=COIN_DEFS.map(function(d){return coins[d.symbol];}).filter(function(c){
    if(watchOnly&&state.watchlist.indexOf(c.symbol)<0)return false;
    if(q&&c.symbol.toLowerCase().indexOf(q)<0&&c.name.toLowerCase().indexOf(q)<0)return false;
    return true;
  });
  $("coinList").innerHTML=list.map(function(c){
    var ch=changePct(c),watched=state.watchlist.indexOf(c.symbol)>=0;
    return '<button type="button" class="coin-row'+(c.symbol===state.selected?" sel":"")+'" data-coin="'+esc(c.symbol)+'">'
      +'<span class="coin-badge" style="background:'+c.color+'">'+esc(c.symbol.slice(0,4))+"</span>"
      +'<span class="grow"><span class="sym">'+esc(c.symbol)+(watched?' <span class="muted">(watching)</span>':"")
      +'</span><br><span class="nm">'+esc(c.name)+'</span></span>'
      +'<span class="pr"><b>'+inr(c.price)+'</b><span class="'+(ch>=0?"up":"down")+'">'+pct(ch)+"</span></span></button>";
  }).join("");
  $("coinEmpty").hidden=list.length>0;
  var rows=$("coinList").querySelectorAll("[data-coin]");
  for(var i=0;i<rows.length;i++)rows[i].addEventListener("click",function(){selectCoin(this.getAttribute("data-coin"));});
}
function drawLine(cv,series,color,fill){
  var ctx=cv.getContext&&cv.getContext("2d");if(!ctx||series.length<2)return;
  var W=cv.width,H=cv.height,padL=78,padR=14,padT=16,padB=24;
  ctx.clearRect(0,0,W,H);
  var hi=Math.max.apply(null,series),lo=Math.min.apply(null,series);
  if(hi===lo){hi*=1.01;lo*=0.99;}
  var pad=(hi-lo)*0.08;hi+=pad;lo-=pad;
  function X(i){return padL+(W-padL-padR)*i/(series.length-1);}
  function Y(v){return padT+(H-padT-padB)*(1-(v-lo)/(hi-lo));}
  ctx.font="11.5px system-ui";ctx.lineWidth=1;
  for(var g=0;g<=4;g++){
    var v=lo+(hi-lo)*g/4,y=Y(v);
    ctx.strokeStyle="#1e332c";ctx.beginPath();ctx.moveTo(padL,y);ctx.lineTo(W-padR,y);ctx.stroke();
    ctx.fillStyle="#9db8ae";ctx.fillText(inr(v),4,y+4);
  }
  ctx.beginPath();
  series.forEach(function(v,i){if(i===0)ctx.moveTo(X(i),Y(v));else ctx.lineTo(X(i),Y(v));});
  ctx.strokeStyle=color;ctx.lineWidth=2.2;ctx.stroke();
  ctx.lineTo(X(series.length-1),H-padB);ctx.lineTo(X(0),H-padB);ctx.closePath();
  ctx.fillStyle=fill;ctx.fill();
  var last=series[series.length-1];
  ctx.fillStyle=color;ctx.beginPath();ctx.arc(X(series.length-1),Y(last),4,0,7);ctx.fill();
  ctx.fillStyle="#eaf4f0";ctx.font="bold 12.5px system-ui";
  ctx.fillText(inr(last),Math.min(X(series.length-1)-70,W-110),Y(last)-10);
}
function renderSelected(){
  var c=coins[state.selected],ch=changePct(c);
  $("selName").textContent=c.symbol+" — "+c.name;
  $("selMeta").textContent="Simulated INR price · not real market data";
  $("selPrice").textContent=inr(c.price);
  var el=$("selChange");
  el.textContent=(ch>=0?"Up ":"Down ")+pct(ch)+" versus simulated previous close";
  el.className=ch>=0?"up":"down";
  $("btnWatch").textContent=state.watchlist.indexOf(c.symbol)>=0?"Remove from watchlist":"Add to watchlist";
  drawLine($("priceChart"),c.history,c.color,"rgba(46,196,182,0.13)");
}
function renderHoldings(){
  $("holdEmpty").hidden=state.holdings.length>0;
  if(!state.holdings.length){$("holdings").innerHTML="";return;}
  var rows=state.holdings.map(function(h){
    var c=coins[h.symbol],val=h.qty*c.price,inv=h.qty*h.buyPrice,pl=val-inv;
    return "<tr><td><b>"+esc(h.symbol)+"</b> <span class='muted'>"+esc(c.name)+"</span>"
      +(h.note?"<br><span class='muted'>"+esc(h.note)+"</span>":"")+"</td>"
      +"<td>"+fmtQty(h.qty)+"</td><td>"+inr(h.buyPrice)+"</td><td>"+inr(c.price)+"</td>"
      +"<td>"+inr(val)+"</td><td class='"+(pl>=0?"up":"down")+"'>"+(pl>=0?"+":"-")+inr(Math.abs(pl))
      +" ("+pct(inv?pl/inv*100:0)+")</td>"
      +"<td><span class='acts'><button type='button' class='mini' data-edit='"+h.id+"'>Edit</button>"
      +"<button type='button' class='mini danger' data-del='"+h.id+"'>Delete</button></span></td></tr>";
  }).join("");
  $("holdings").innerHTML="<table><thead><tr><th>Coin</th><th>Qty</th><th>Buy price</th><th>Simulated price</th><th>Value</th><th>Profit / loss</th><th></th></tr></thead><tbody>"+rows+"</tbody></table>";
  var edits=$("holdings").querySelectorAll("[data-edit]"),dels=$("holdings").querySelectorAll("[data-del]");
  edits.forEach(function(b){b.addEventListener("click",function(){startEdit(Number(b.getAttribute("data-edit")));});});
  dels.forEach(function(b){b.addEventListener("click",function(){
    deleteHolding(Number(b.getAttribute("data-del")));
    if(editingId===Number(b.getAttribute("data-del")))cancelEdit();
    renderAll();
  });});
}
function renderDonut(){
  var cv=$("donut"),ctx=cv.getContext&&cv.getContext("2d");
  var alloc=allocation();
  if(ctx){
    var W=cv.width,H=cv.height,cx=W/2,cy=H/2,R=Math.min(W,H)/2-14,r=R*0.58;
    ctx.clearRect(0,0,W,H);
    if(!alloc.length){
      ctx.strokeStyle="#26453c";ctx.lineWidth=R-r;
      ctx.beginPath();ctx.arc(cx,cy,(R+r)/2,0,7);ctx.stroke();
      ctx.fillStyle="#9db8ae";ctx.font="14px system-ui";ctx.textAlign="center";
      ctx.fillText("No holdings",cx,cy+5);ctx.textAlign="left";
    }else{
      var start=-Math.PI/2;
      alloc.forEach(function(a){
        var sweep=a.share/100*Math.PI*2;
        ctx.fillStyle=a.color;ctx.beginPath();
        ctx.arc(cx,cy,R,start,start+sweep);
        ctx.arc(cx,cy,r,start+sweep,start,true);
        ctx.closePath();ctx.fill();
        start+=sweep;
      });
      ctx.fillStyle="#eaf4f0";ctx.font="bold 17px system-ui";ctx.textAlign="center";
      ctx.fillText(inr(portfolioTotals().value),cx,cy+2);
      ctx.fillStyle="#9db8ae";ctx.font="11.5px system-ui";
      ctx.fillText("simulated value",cx,cy+20);ctx.textAlign="left";
    }
  }
  $("legend").innerHTML=alloc.map(function(a){
    return "<div><i style='background:"+a.color+"'></i>"+esc(a.symbol)
      +"<span>"+inr(a.value)+" · "+a.share.toFixed(1)+"%</span></div>";
  }).join("");
}
function renderValueChart(){
  var series=valueHistory.length>=2?valueHistory:[portfolioTotals().value,portfolioTotals().value];
  drawLine($("valueChart"),series,"#e8b64c","rgba(232,182,76,0.13)");
}
function renderAlerts(){
  $("alertList").innerHTML=state.alerts.map(function(a){
    return "<div class='alert-row"+(a.triggered?" triggered":"")+"'><span><b>"+esc(a.symbol)+"</b> "
      +esc(a.dir)+" "+inr(a.price)+"<br><span class='tag"+(a.triggered?"":" wait")+"'>"
      +(a.triggered?"Triggered at "+esc(a.triggeredAt||"")+" (simulated)":"Waiting (simulated)")
      +"</span></span><button type='button' class='mini danger' data-alert-del='"+a.id+"'>Delete</button></div>";
  }).join("");
  var btns=$("alertList").querySelectorAll("[data-alert-del]");
  btns.forEach(function(b){b.addEventListener("click",function(){
    state.alerts=state.alerts.filter(function(a){return a.id!==Number(b.getAttribute("data-alert-del"));});
    save();renderAlerts();
  });});
}
function renderAll(){
  renderHeader();renderCoinList();renderSelected();renderHoldings();
  renderDonut();renderValueChart();renderAlerts();syncConverter("qty");
}
function selectCoin(sym){if(!coins[sym])return;state.selected=sym;save();renderCoinList();renderSelected();}

/* ---------- converter ---------- */
function syncConverter(from){
  var c=coins[$("convCoin").value]||coins[state.selected];
  if(from==="qty"){
    var q=parseFloat($("convQty").value);
    $("convInr").value=isFinite(q)&&q>=0?Math.round(q*c.price*100)/100:"";
  }else{
    var v=parseFloat($("convInr").value);
    $("convQty").value=isFinite(v)&&v>=0?Math.round(v/c.price*1e8)/1e8:"";
  }
  $("convNote").textContent="1 "+c.symbol+" = "+inr(c.price)+" at the simulated price. Not real market data.";
}

/* ---------- form handling ---------- */
var editingId=null;
function startEdit(id){
  var h=null;state.holdings.forEach(function(x){if(x.id===id)h=x;});
  if(!h)return;
  editingId=id;
  $("hCoin").value=h.symbol;$("hQty").value=h.qty;$("hBuy").value=h.buyPrice;$("hNote").value=h.note;
  $("formTitle").textContent="Edit holding";
  $("btnSaveHolding").textContent="Save changes";
  $("btnCancelEdit").hidden=false;
  $("formMsg").textContent="";
}
function cancelEdit(){
  editingId=null;
  $("hQty").value="";$("hBuy").value="";$("hNote").value="";
  $("formTitle").textContent="Add holding";
  $("btnSaveHolding").textContent="Add holding";
  $("btnCancelEdit").hidden=true;
}

function fillCoinSelects(){
  var opts=COIN_DEFS.map(function(d){
    return '<option value="'+esc(d.symbol)+'">'+esc(d.symbol)+" — "+esc(d.name)+"</option>";}).join("");
  ["hCoin","convCoin","alertCoin"].forEach(function(id){$(id).innerHTML=opts;});
  $("convCoin").value=state.selected;
}

function init(){
  load();fillCoinSelects();
  valueHistory=[portfolioTotals().value];
  renderAll();
  $("search").addEventListener("input",renderCoinList);
  $("watchOnly").addEventListener("change",renderCoinList);
  $("btnWatch").addEventListener("click",function(){
    var i=state.watchlist.indexOf(state.selected);
    if(i>=0)state.watchlist.splice(i,1);else state.watchlist.push(state.selected);
    save();renderCoinList();renderSelected();
  });
  $("holdingForm").addEventListener("submit",function(ev){
    ev.preventDefault();
    var symbol=$("hCoin").value,qty=parseFloat($("hQty").value),
        buy=parseFloat($("hBuy").value),note=$("hNote").value.trim();
    var res=editingId!=null?updateHolding(editingId,symbol,qty,buy,note)
                            :addHolding(symbol,qty,buy,note);
    var msg=$("formMsg");
    msg.textContent=res.ok?res.message:res.error;
    msg.className="msg "+(res.ok?"ok":"err");
    if(res.ok){cancelEdit();renderAll();}
  });
  $("btnCancelEdit").addEventListener("click",cancelEdit);
  $("convCoin").addEventListener("change",function(){syncConverter("qty");});
  $("convQty").addEventListener("input",function(){syncConverter("qty");});
  $("convInr").addEventListener("input",function(){syncConverter("inr");});
  $("btnAlert").addEventListener("click",function(){
    var symbol=$("alertCoin").value,dir=$("alertDir").value,price=parseFloat($("alertPrice").value);
    var msg=$("alertMsg");
    if(!coins[symbol]||!(price>0)||!isFinite(price)){
      msg.textContent="Enter a valid INR level above zero.";msg.className="msg err";return;
    }
    state.alerts.push({id:nextId++,symbol:symbol,dir:dir,price:price,triggered:false,triggeredAt:""});
    checkAlerts();save();renderAlerts();
    msg.textContent="Alert added for "+symbol+" "+dir+" "+inr(price)+" (simulated price).";
    msg.className="msg ok";
  });
  $("btnExport").addEventListener("click",function(){
    var text=exportJSON(),msg=$("ioMsg");
    try{
      var blob=new Blob([text],{type:"application/json"});
      var url=URL.createObjectURL(blob);
      var a=document.createElement("a");
      a.href=url;a.download="coinledger-portfolio.json";
      document.body.appendChild(a);a.click();a.remove();
      setTimeout(function(){URL.revokeObjectURL(url);},1000);
      msg.textContent="Portfolio JSON downloaded ("+state.holdings.length+" holding(s)).";
    }catch(e){
      $("importBox").hidden=false;
      $("importText").value=text;
      msg.textContent="Download unavailable here; your portfolio JSON is shown in the box below — copy it.";
    }
    msg.className="msg ok";
  });
  $("btnImportToggle").addEventListener("click",function(){
    $("importBox").hidden=!$("importBox").hidden;
  });
  $("btnImport").addEventListener("click",function(){
    var res=importJSON($("importText").value);
    var msg=$("ioMsg");
    msg.textContent=res.ok?res.message:res.error;
    msg.className="msg "+(res.ok?"ok":"err");
    if(res.ok){cancelEdit();renderAll();}
  });
  $("btnTicks").addEventListener("click",function(){
    ticking=!ticking;
    this.textContent=ticking?"Pause ticks":"Resume ticks";
    $("tickNote").textContent=ticking?"Simulated ticks every 2 seconds.":"Ticks paused — simulated prices are frozen.";
  });
  setInterval(function(){
    if(!ticking)return;
    var fired=tickOnce();
    if(fired.length){
      var msg=$("alertMsg");
      msg.textContent="Alert triggered (simulated): "+fired.map(function(a){
        return a.symbol+" "+a.dir+" "+inr(a.price);}).join(", ")+".";
      msg.className="msg ok";
      save();
    }
    renderHeader();renderCoinList();renderSelected();renderHoldings();
    renderDonut();renderValueChart();renderAlerts();syncConverter("qty");
    if(tickCount%10===0)save();
  },2000);
}
document.addEventListener("DOMContentLoaded",init);

/* Small API surface used by the automated double-check. */
window.CryptoApp={COIN_DEFS:COIN_DEFS,coins:coins,state:state,tickOnce:tickOnce,checkAlerts:checkAlerts,
  addHolding:addHolding,updateHolding:updateHolding,deleteHolding:deleteHolding,
  portfolioTotals:portfolioTotals,allocation:allocation,exportJSON:exportJSON,importJSON:importJSON,
  changePct:changePct,selectCoin:selectCoin,inr:inr,esc:esc,LS_KEY:LS_KEY};
