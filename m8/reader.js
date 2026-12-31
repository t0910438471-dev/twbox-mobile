(()=>{
'use strict';
// 僅處理已裁好的單一報價欄。字模由本機字型產生，僅在記憶體中快取。
const NX=14, NY=20, len=NX*NY, min=Math.min, max=Math.max;
const median=a=>a.sort((x,y)=>x-y)[Math.floor(a.length/2)];
let bank;
function norm(mask,stride,x0,y0,w,h){
  // 像素面積取樣，讓不同字級與筆畫粗細可比較。
  const a=new Float32Array(len),sx=NX/w,sy=NY/h;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    if(!mask[(y+y0)*stride+x+x0])continue;
    const l=x*sx,r=(x+1)*sx,t=y*sy,b=(y+1)*sy;
    for(let j=Math.floor(t);j<min(b,NY);j++){
      const wy=min(b,j+1)-max(t,j);
      for(let i=Math.floor(l);i<min(r,NX);i++)
        a[j*NX+i]+=wy*(min(r,i+1)-max(l,i));
    }
  }
  let sum=0;
  for(const z of a)sum+=z*z;
  if(sum<1)return null;
  const scale=1/Math.sqrt(sum);
  for(let i=0;i<len;i++)a[i]*=scale;
  return {a,aspect:w/h};
}
function templates(){
  if(bank)return bank;
  const result=[],c=document.createElement('canvas');
  c.width=64;c.height=68;
  const g=c.getContext('2d',{willReadFrequently:true});
  const mask=new Uint8Array(c.width*c.height);
  for(const font of ['Arial','system-ui','"Segoe UI"','"Microsoft JhengHei"','Verdana','Tahoma','Roboto','monospace','sans-serif','"Times New Roman"']){
    for(const weight of [400,700])for(const px of [24,48]){
      g.font=weight+' '+px+'px '+font;
      for(let d=0;d<=9;d++){
        g.clearRect(0,0,64,68);g.fillText(String(d),5,55);
        const rgba=g.getImageData(0,0,64,68).data;
        let l=64,r=-1,t=68,b=-1;
        for(let i=0;i<mask.length;i++){
          if(mask[i]=+(rgba[i*4+3]>=124)){
            const x=i%64,y=i>>6;
            l=min(l,x);r=max(r,x);t=min(t,y);b=max(b,y);
          }
        }
        if(r>l&&b>t)result.push({...norm(mask,64,l,t,r-l+1,b-t+1),d});
      }
    }
  }
  bank=result;return bank;
}
function digit(f){
  if(!f||f.aspect<.16||f.aspect>1.04)return null;
  const scores=new Float32Array(10);
  for(const item of templates()){
    const delta=Math.abs(f.aspect-item.aspect);
    if(delta>.27)continue;
    let dot=0;
    for(let j=0;j<len;j++)dot+=item.a[j]*f.a[j];
    const score=dot-.11*delta;
    if(score>scores[item.d])scores[item.d]=score;
  }
  const best=Math.max(...scores),d=scores.indexOf(best);scores[d]=0;
  const margin=best-Math.max(...scores);
  if(best<.84||margin<.037)return null;
  return {d,confidence:min(best,.69+margin*2.8)};
}
function parse(signal,W,H,threshold){
  const mask=new Uint8Array(signal.length),counts=new Int32Array(H);
  for(let i=0;i<signal.length;i++)if(signal[i]>=threshold){
    mask[i]=1;counts[Math.floor(i/W)]++;
  }
  // 不任選其中一行，避免把另一列的數字當成交價。
  let from=-1,to=-1,bands=0;
  for(let y=0;y<=H;y++){
    if(counts[y]){if(from===-1)from=y;continue}
    if(from>=0){
      if(y-from>=4){bands++;to=y}
      from=-1;
    }
  }
  if(bands!==1||to<12)return null;
  const stack=new Int32Array(signal.length),parts=[];
  for(let i=0;i<mask.length;i++){
    if(mask[i]!==1)continue;
    let n=0,l=W,r=-1,t=H,b=-1,total=0;
    stack[n++]=i;mask[i]=2;
    while(n){
      const p=stack[--n],x=p%W,y=Math.floor(p/W);
      total++;l=min(l,x);r=max(r,x);t=min(t,y);b=max(b,y);
      for(let j=max(0,y-1);j<=min(H-1,y+1);j++){
        for(let k=max(0,x-1);k<=min(W-1,x+1);k++){
          const m=j*W+k;
          if(mask[m]===1){mask[m]=2;stack[n++]=m}
        }
      }
    }
    if(total<2)continue;
    parts.push({l,r,t,b,w:r-l+1,h:b-t+1,total});
    if(parts.length>25)return null;
  }
  const maxH=max(0,...parts.map(p=>p.h));
  const nums=parts.filter(p=>p.h>=maxH*.75);
  if(!nums.length||nums.length>12)return null;
  const ht=median(nums.map(p=>p.h)),baseline=median(nums.map(p=>p.b));
  if(ht<13)return null;
  parts.sort((a,b)=>a.l-b.l);
  let text='',confidence=.995,prev=-1;
  for(const p of parts){
    if(p.l<=0||p.r>=W-1||p.t<=0||p.b>=H-1)return null;
    const gap=p.l-prev-1;
    if(prev>=0&&(gap<-.04*ht||gap>.57*ht))return null;
    prev=p.r;
    if(p.h>=.79*ht&&p.h<=1.18*ht&&Math.abs(p.b-baseline)<=max(2,.12*ht)){
      const out=digit(norm(mask,W,p.l,p.t,p.w,p.h));
      if(!out)return null;
      confidence=min(confidence,out.confidence);
      text+=out.d;
    }else{
      if(p.h>.51*ht||p.w>.33*ht||p.t<baseline-.35*ht||p.b>baseline+.35*ht||p.b<baseline-.13*ht||p.total<max(3,.004*ht*ht))return null;
      const drop=(p.b-baseline)/ht;
      if(drop>=.095&&p.h/p.w>=1.23)text+=',';
      else if(drop<=.072&&p.h/p.w<=1.55&&p.w/p.h<=1.7)text+='.';
      else return null;
    }
  }
  if(!/^(?:0|[1-9]\d*|[1-9]\d{0,2}(?:,\d{3})+)(?:\.\d{1,4})?$/.test(text))return null;
  return {value:Number(text.replace(/,/g,'')),confidence,text};
}
window.readM8Number=function(canvas){
  try{
    const W=canvas.width,H=canvas.height;
    if(W<5||H<15||W*H>2400000||W>6000||H>1800)return null;
    const rgba=canvas.getContext('2d',{willReadFrequently:true}).getImageData(0,0,W,H).data;
    // 邊框中位數估計底色，使用各色通道最大差異，兼容深淺底及透明背景。
    const edges=[[],[],[],[]];
    function collect(i){for(let k=0;k<4;k++)edges[k].push(rgba[4*i+k])}
    for(let x=0;x<W;x++){collect(x);collect((H-1)*W+x)}
    for(let y=1;y<H-1;y++){collect(y*W);collect((y+1)*W-1)}
    const bg=edges.map(median),hist=new Uint32Array(256),signal=new Uint8Array(W*H);
    for(let i=0,j=0;i<signal.length;i++,j+=4){
      const a=rgba[j+3],dif=max(Math.abs(a-bg[3]),Math.abs(rgba[j]-bg[0])*a/255,Math.abs(rgba[j+1]-bg[1])*a/255,Math.abs(rgba[j+2]-bg[2])*a/255);
      signal[i]=Math.round(dif);hist[signal[i]]++;
    }
    let peak=255,area=0;
    while(peak>0&&(area+=hist[peak])<max(8,W*H*.003))peak--;
    if(peak<55)return null;
    const votes=[];
    for(const frac of [.48,.61,.38]){
      const q=parse(signal,W,H,Math.round(peak*frac));
      if(!q)continue;
      if(votes.length&&votes[0].text!==q.text)return null;
      votes.push(q);
    }
    if(votes.length<2)return null;
    const confidence=votes.reduce((s,q)=>s+q.confidence,0)/votes.length-(votes.length===2?.035:0);
    if(confidence<.8)return null;
    return {...votes[0],confidence:Math.round(confidence*1000)/1000};
  }catch{return null}
};
})();
