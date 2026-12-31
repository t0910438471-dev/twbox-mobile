(() => {
'use strict';
const red='#ff626c',green='#32daa3',gold='#ffcf72',grid='#252b36',gray='#99a8be',text='#e4e9f3';
const valid=Number.isFinite, price=n=>valid(n)&&n>0, tone=n=>n>0?red:n<0?green:gray;
const num=(n,dp=2)=>valid(n)?n.toLocaleString('en-US',{minimumFractionDigits:dp,maximumFractionDigits:dp}):'—';
const sign=n=>(n>0?'+':'')+num(n),fmt=n=>price(n)?num(n):'—';
const date=(d,long=false)=>/^\d{8}$/.test(String(d))?(long?String(d).slice(0,4)+'/':'')+String(d).slice(4,6)+'/'+String(d).slice(6):'—';
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
const label=(x,y,value,color=gray,anchor='start',size=11,weight=450)=>`<text x="${x}" y="${y}" fill="${color}" text-anchor="${anchor}" font-size="${size}" font-weight="${weight}">${value}</text>`;
const line=(x,y,r,b,c=grid,dash='',opacity=1,w=1)=>`<line x1="${x}" y1="${y}" x2="${r}" y2="${b}" stroke="${c}" stroke-width="${w}" stroke-dasharray="${dash||'none'}" opacity="${opacity}"/>`;
const box=(x,y,w,h,c,r=0,a=1)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${c}" opacity="${a}"/>`;
const dot=(x,y,r,c)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`;
const instances=new WeakMap();
let seq=0;
window.drawMarket=function(el,rows,opt={}){
  instances.get(el)?.();
  const data=Array.isArray(rows)?rows.map(r=>r||{}):[],n=data.length,unit=opt.unit==='億'?'億':'張',candle=opt.type==='candle';
  if(!data.some(r=>price(r.c))){
    el.innerHTML='<div style="display:grid;place-items:center;height:100%;font-size:14px;color:#a4acb9">尚無日線資料</div>';
    return;
  }
  const id='m8fill'+(++seq);
  const ma=data.map((r,i)=>{
    if(i<4)return null;
    let sum=0;
    for(let j=i-4;j<=i;j++){if(!price(data[j].c))return null;sum+=data[j].c}
    return sum/5;
  });
  const hasBar=r=>[r.o,r.h,r.l,r.c].every(price)&&r.l<=Math.min(r.c,r.o)&&r.h>=Math.max(r.c,r.o);
  const prices=data.flatMap(r=>candle&&hasBar(r)?[r.h,r.l]:price(r.c)?[r.c]:[]);
  const bb=opt.bands||[];
  for(const v of bb)if(valid(v?.mid))prices.push(v.upper,v.lower);
  const maxV=Math.max(0,...data.map(r=>valid(r.v)?r.v:0));
  let lo=Math.min(...prices),hi=Math.max(...prices);
  const span=Math.max(hi-lo,hi*.003,.02);
  const levels=[[opt.high,'壓',gold],[opt.low,'撐','#62cde8']].filter(([p])=>price(p));
  for(const [p] of levels)if(p>=lo-span*.35&&p<=hi+span*.35){hi=Math.max(hi,p);lo=Math.min(lo,p)}
  const pad=(Math.max(0,span-(hi-lo))/2)+span*.105;
  lo=Math.max(0,lo-pad);hi+=pad;
  let index=n-1,active=false,drag=null,W=0,H=0,renderSelection,fromEvent;
  const host=document.createElement('div');
  host.style.cssText='height:100%;width:100%;font-family:system-ui,"Microsoft JhengHei",sans-serif;font-variant-numeric:tabular-nums;cursor:crosshair;touch-action:pan-y pinch-zoom;-webkit-user-select:none;user-select:none;outline-offset:2px';
  host.tabIndex=0;
  for(const [k,v] of Object.entries({role:'slider','aria-label':(candle?'日K':'收盤走勢')+'，左右鍵逐日查價','aria-valuemin':1,'aria-valuemax':n}))host.setAttribute(k,v);
  el.replaceChildren(host);

  function layout(){
    const w=host.clientWidth,h=host.clientHeight;
    if(!w||!h||W===w&&H===h)return;
    W=w;H=h;
    const small=W<520, tiny=W<355,fs=small?11:12;
    const L=3,R=W-Math.max(56,fmt(hi).length*7.4+10),T=small?66:57,B=H-(small?67:84),V=B+10,F=H-24;
    const step=(R-L)/n,x=i=>L+step*(i+.5),y=p=>B-(p-lo)/(hi-lo)*(B-T);
    const bw=clamp(step*.68,.75,small?10:15),ticks=small?3:4;
    const volY=v=>F-(F-V)*(v/maxV);
    const tickDP=hi-lo<.05?3:hi-lo<5?2:hi-lo<50?1:0;
    const xd=Math.max(2,Math.min(n,Math.floor((R-L)/68)+1,8));
    let bg='',path='',bars='',curve='',area='',avg='',tags='',axis='';
    for(let i=0;i<=ticks;i++){
      const p=hi-(hi-lo)*i/ticks;
      bg+=line(L,y(p),R,y(p));
      if(!price(data[n-1].c)||Math.abs(y(p)-y(data[n-1].c))>17)
        axis+=label(W-3,y(p)+4,num(p,tickDP),gray,'end',fs);
    }
    bg+=line(L,F,R,F);
    for(let k=0;k<(n===1?1:xd);k++){
      const i=Math.round(k*(n-1)/(xd-1)),a=x(i);
      bg+=line(a,T,a,F,grid,'3 4',.72);
      axis+=label(clamp(a,19,R-14),H-6,date(data[i].d),gray,'middle',fs);
    }
    if(maxV>0)axis+=label(W-3,V+6,maxV>=10000?num(maxV/10000,1)+'萬':num(maxV,maxV<10?2:0),gray,'end',fs);
    axis+=label(W-3,F,unit==='億'?'額（億）':'量（張）',gray,'end',fs);
    for(let i=0;i<n;i++){
      const r=data[i],prev=data[i-1],a=x(i),col=price(r.prev)&&price(r.c)?tone(r.c-r.prev):gray;
      if(valid(r.v)&&r.v>0){
        const size=Math.max(1,F-volY(r.v));
        bars+=box(a-bw/2,F-size,bw,size,col,Math.min(1,bw/3),.72);
      }
      if(price(r.c)){
        const b=y(r.c);
        if(candle&&hasBar(r)){
          const c=tone(r.c-r.o),cy=y(r.o);
          path+=line(a,y(r.h),a,y(r.l),c,'',1,1.1)+box(a-bw/2,Math.min(b,cy),bw,Math.max(1.2,Math.abs(b-cy)),c,Math.min(.6,bw/4));
        }else if(!candle&&price(prev?.c)){
          curve+=line(x(i-1),y(prev.c),a,b,col,'',1,1.95)+dot(a,b,.96,col);
          area+=`M${x(i-1)} ${B}V${y(prev.c)}L${a} ${b}V${B}Z`;
        }else if(candle||!price(data[i+1]?.c))curve+=dot(a,b,2.1,col);
      }
      if(valid(ma[i]))avg+=(valid(ma[i-1])?'L':'M')+a+' '+y(ma[i]);
    }
    const last=data[n-1];
    if(price(last.c)){
      const b=y(last.c),col=price(last.prev)?tone(last.c-last.prev):gray;
      axis+=line(x(n-1),b,R+2,b,col)+box(R+2,b-10,W-R-2,20,col,4)+label((R+W)/2+1,b+4,fmt(last.c),'#0c1016','middle',11.5,740);
      if(!candle)axis+=dot(x(n-1),b,4.8,'#111621')+dot(x(n-1),b,3.25,col);
    }
    const placed=[];
    for(const [p,key,c] of levels){
      const b=y(p),inside=b>=T&&b<=B;
      let pY=clamp(b,T+8,B-8);
      if(placed.some(t=>Math.abs(t-pY)<19))pY=placed[0]+(placed[0]>(T+B)/2?-19:19);
      placed.push(pY);
      const str=(inside?'':b<T?'↑':'↓')+key+' '+fmt(p);
      if(inside)tags+=line(L,b,R,b,c,'5 4',.7);
      tags+=box(L,pY-9,str.length*6.8+13,18,'#10151e',4,.96)+label(L+5,pY+4,str,c,'start',11,600);
    }
    host.innerHTML=`<svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true" viewBox="0 0 ${W} ${H}" style="display:block;width:100%;height:100%;overflow:hidden;pointer-events:none"><defs><linearGradient id="${id}" x1="0%" x2="0%" y1="0%" y2="100%"><stop stop-color="#647d9b" stop-opacity=".23"/><stop offset="1" stop-color="#647d9b" stop-opacity=".015"/></linearGradient></defs>${bg}<path d="${area}" fill="url(#${id})"/>${bb.length?window.M8Tech.paths(bb,x,y):''}${bars}${path}${curve}<path d="${avg}" stroke="${gold}" fill="none" stroke-width="1.6" stroke-linejoin="round"/>${tags}${axis}<g data-readout=""></g></svg>`;
    const readout=host.querySelector('[data-readout]');
    fromEvent=e=>clamp(Math.floor(((e.clientX-host.getBoundingClientRect().left)*W/host.getBoundingClientRect().width-L)/step),0,n-1);
    renderSelection=()=>{
      const r=data[index],a=x(index),change=price(r.prev)&&price(r.c)?r.c-r.prev:null;
      const inc=valid(change)?sign(change/r.prev*100)+'%':'—';
      const v=valid(r.v)&&r.v>=0?num(r.v,unit==='張'&&Number.isInteger(r.v)?0:2)+unit:'—';
      const mv=fmt(ma[index]),dt=date(r.d,true);
      let s=label(1,15,dt,active?gold:text,'start',tiny?11:12,650)
           +label(tiny?W*.4:small?W*.43:110,15,(valid(change)&&!tiny?sign(change)+'  ':'')+inc,tone(change),small?'middle':'start',tiny?11:12,670)
           +label(W-2,15,(unit==='億'?'額 ':'量 ')+v,text,'end',tiny?11:12,550);
      const items=[['開',r.o],['高',r.h],['低',r.l],['收',r.c],['MA5',ma[index]]];
      const stacked=W<440;
      items.forEach(([k,p],j)=>{
        const c=j===4?gold:j===3?text:'#c5cede',pos=1+(W-2)*j/5;
        if(stacked)s+=label(pos,32,k,j===4?gold:gray,'start',10.5)+label(pos,48,fmt(p),c,'start',tiny?10.5:11.5,580);
        else s+=label(pos,37,k,j===4?gold:gray,'start',fs)+label(pos+(j===4?31:17),37,fmt(p),c,'start',fs,580);
      });
      if(active){
        const zx=clamp(a,41,W-41);
        s+=line(a,T-4,a,F,gold,'3 3',.82)+box(zx-41,H-22,82,22,gold,4)+label(zx,H-7,dt,'#0d1116','middle',12,700);
        if(price(r.c)){
          const b=y(r.c);
          s+=line(L,b,R,b,gold,'3 4',.75)+dot(a,b,5.2,'#111621')+dot(a,b,3.4,gold);
        }
      }
      readout.innerHTML=s;
      host.setAttribute('aria-valuenow',index+1);
      host.setAttribute('aria-valuetext',dt+' 開 '+fmt(r.o)+' 高 '+fmt(r.h)+' 低 '+fmt(r.l)+' 收 '+fmt(r.c)+' 漲跌 '+inc+' 成交 '+v+' 五日均線 '+mv);
    };
    renderSelection();
  }
  function select(i,show=true){
    if(!renderSelection||index===i&&active===show)return;
    index=i;active=show;renderSelection();
    if(typeof opt.onSelect==='function')opt.onSelect(data[i],i);
  }
  host.onpointerdown=e=>{
    if(!fromEvent||e.isPrimary===false||e.button!==0)return;
    drag=e.pointerId;
    if(host.setPointerCapture&&host.hasPointerCapture?.(drag)===false)try{host.setPointerCapture(drag)}catch{}
    select(fromEvent(e));
  };
  host.onpointermove=e=>{if(fromEvent&&(drag===e.pointerId||e.pointerType==='mouse'))select(fromEvent(e))};
  host.onpointerleave=e=>{if(e.pointerType==='mouse'&&drag===null)select(n-1,false)};
  host.onpointerup=host.onpointercancel=()=>{drag=null};
  host.onkeydown=e=>{
    const k={ArrowLeft:index-1,ArrowRight:index+1,Home:0,End:n-1,Escape:n-1}[e.key];
    if(valid(k)){e.preventDefault();select(clamp(k,0,n-1),e.key!=='Escape')}
  };
  host.onblur=()=>select(n-1,false);
  layout();
  const ro=typeof ResizeObserver==='function'?new ResizeObserver(()=>{if(host.parentNode!==el)ro.disconnect();else layout()}):null;
  ro?.observe(host);
  instances.set(el,()=>ro?.disconnect());
};
})();
