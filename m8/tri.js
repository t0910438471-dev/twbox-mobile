'use strict'
// 只用已完成的日線選歷史對照組。即時成交只更新價位提示。
;(()=>{
 const ref={"20221230":{"HBLO":[12,5,158,216],"HBL":[23,16,325,374],"HB":[538,544,774,2405],"HALO":[94,65,1133,1377],"HAL":[170,125,2299,2596],"HA":[3602,2832,6000,16046],"HBMO":[132,137,243,808],"HBM":[236,214,388,1210],"HAMO":[1015,800,2072,5687],"HAM":[1581,1172,3102,8488],"HBMU":[49,26,41,165],"HAMU":[243,103,292,1055],"HBHU":[159,174,29,420],"HBH":[279,314,61,821],"HAHU":[753,689,198,1909],"HAH":[1851,1535,599,4962],"HBMF":[52,44,99,214],"HAMF":[263,195,675,1444],"HBHO":[103,125,28,363],"HAHO":[805,682,343,2453],"HAHF":[37,23,12,90],"HAHD":[256,141,46,510],"HBLF":[10,11,164,156],"HALF":[75,60,1150,1207],"HAMD":[60,74,63,302],"HNHO":[479,492,249,1613],"HNH":[1125,1080,430,3282],"HN":[2481,2070,4794,11953],"HNHD":[121,100,34,309],"HNMO":[785,614,1658,4402],"HNM":[1212,895,2485,6580],"HNHU":[506,472,141,1293],"HNMF":[204,143,542,1133],"HNLO":[81,52,926,1088],"HNL":[144,95,1879,2091],"HNHF":[19,16,6,67],"HNMD":[37,63,49,221],"HNLF":[63,43,941,993],"HNMU":[186,75,236,824],"HSMO":[98,49,171,477],"HSM":[133,63,229,698],"HS":[583,218,432,1688],"HSMF":[7,8,34,97],"HSHO":[223,65,66,477],"HSH":[447,141,108,859],"HSLO":[1,8,49,73],"HSL":[3,14,95,131],"HSHD":[127,32,10,179],"HSHU":[88,43,28,196],"HSLF":[2,6,45,58],"GNMF":[1365,844,4554,7898],"GNM":[6235,4120,17225,35767],"GN":[11846,8398,45464,70692],"GAMF":[1806,1105,5862,10386],"GAM":[8712,5419,22436,48102],"GA":[17951,11321,58573,95791],"GNMO":[4185,2880,11601,24536],"GAMO":[5795,3756,15099,33011],"GSMO":[722,299,1591,3909],"GSM":[1145,433,2349,5605],"GS":[3338,973,4794,10928],"GNLO":[1014,640,9709,10380],"GNL":[2177,1152,25877,22996],"GALO":[1311,756,12266,13332],"GAL":[2800,1375,32747,29249],"GNLF":[1152,506,16128,12553],"GALF":[1470,610,20420,15819],"GBMF":[299,188,791,1612],"GBM":[1332,866,2862,6730],"GB":[2767,1950,8315,14171],"GBLF":[247,72,3200,2410],"GBL":[478,147,4983,4405],"GSLO":[69,43,783,971],"GSL":[145,76,1887,1848],"GNMD":[227,227,397,1290],"GAMD":[449,299,561,1974],"GBLO":[228,73,1774,1981],"GSMF":[142,73,517,876],"GBHO":[467,426,318,1687],"GBH":[957,937,470,3036],"GAHO":[3010,2360,2245,10346],"GAH":[6439,4527,3390,18440],"GNMU":[458,169,673,2043],"GAMU":[662,259,914,2731],"GSHD":[957,124,87,998],"GSH":[2048,464,558,3475],"GAHD":[1532,516,360,2620],"GBMO":[888,577,1907,4566],"GSLF":[71,32,1092,856],"GSHO":[865,242,390,1949],"GNHO":[1678,1692,1537,6710],"GNH":[3434,3126,2362,11929],"GSMU":[88,17,115,257],"GBMU":[116,73,126,431],"GBHU":[407,432,118,1100],"GAHU":[1789,1583,688,5116],"GNHD":[513,332,252,1440],"GNHF":[82,43,68,235],"GAHF":[108,68,97,358],"GSHU":[221,92,65,472],"GSMD":[193,44,126,563],"GALU":[16,0,42,67],"GNHU":[1161,1059,505,3544],"GBMD":[29,28,38,121],"GBHD":[62,60,21,182],"GBHF":[21,19,13,67]},"20251231":{"HBLO":[28,7,241,334],"HBL":[46,18,502,588],"HB":[1265,977,1349,4648],"HALO":[122,70,1356,1675],"HAL":[213,135,2786,3117],"HA":[5100,3775,7421,21094],"HBMO":[286,207,450,1498],"HBM":[496,311,701,2274],"HAMO":[1332,971,2562,7229],"HAM":[2109,1426,3826,10811],"HBMU":[88,35,72,276],"HAMU":[314,123,354,1287],"HBHU":[381,348,53,859],"HBH":[723,648,146,1786],"HAHU":[1170,1004,262,2798],"HAH":[2778,2214,809,7166],"HBMF":[114,61,173,461],"HAMF":[371,247,835,1920],"HBHO":[306,272,82,831],"HAHO":[1205,1010,477,3571],"HAHF":[50,32,18,142],"HAHD":[353,168,52,655],"HBLF":[17,11,258,252],"HALF":[90,65,1413,1429],"HAMD":[92,85,75,375],"HNHO":[652,665,316,2192],"HNH":[1506,1410,539,4367],"HN":[3127,2561,5598,14488],"HNHD":[145,116,37,368],"HNMO":[943,714,1927,5194],"HNM":[1457,1049,2875,7741],"HNHU":[685,608,179,1710],"HNMF":[250,178,626,1355],"HNLO":[93,54,1063,1255],"HNL":[164,102,2184,2380],"HNHF":[24,21,7,97],"HNMD":[49,71,60,257],"HNLF":[71,48,1108,1115],"HNMU":[215,86,262,935],"HSMO":[103,50,185,537],"HSM":[156,66,250,796],"HS":[708,237,474,1958],"HSMF":[7,8,36,104],"HSHO":[247,73,79,548],"HSH":[549,156,124,1013],"HSMD":[35,6,9,79],"HSLO":[1,9,52,86],"HSL":[3,15,100,149],"HSHD":[189,34,11,229],"HSMU":[11,2,20,76],"HSHU":[104,48,30,229],"HSLF":[2,6,47,62],"GNMF":[1660,1035,5549,9611],"GNM":[7549,4992,20846,43296],"GN":[14502,10249,54548,85569],"GAMF":[2484,1417,7729,13903],"GAM":[11580,6837,29243,63339],"GA":[24110,14603,75656,126230],"GNMO":[5065,3491,14047,29822],"GAMO":[7664,4738,19703,43588],"GSMO":[768,340,1766,4405],"GSM":[1226,489,2580,6296],"GS":[3864,1087,5309,12558],"GNLO":[1177,769,11553,12279],"GNL":[2540,1411,30724,26973],"GALO":[1706,929,15636,17007],"GAL":[3628,1725,41772,37137],"GNLF":[1352,636,19117,14622],"GALF":[1898,787,26057,20013],"GBMF":[679,306,1635,3373],"GBM":[2805,1356,5817,13747],"GB":[5744,3267,15799,28103],"GBLF":[475,118,5808,4496],"GBL":[938,230,9056,8181],"GSLO":[74,50,846,1065],"GSL":[150,84,1992,1983],"GNMD":[286,264,471,1524],"GAMD":[574,356,694,2459],"GBLO":[455,110,3237,3663],"GSMF":[145,76,545,919],"GBHO":[1007,788,645,3472],"GBH":[2001,1681,926,6175],"GAHO":[4196,3129,3107,14547],"GAH":[8902,6041,4641,25754],"GBMO":[1831,907,3890,9361],"GSLF":[71,33,1132,895],"GNMU":[538,202,779,2339],"GAMU":[858,326,1117,3389],"GSHD":[1265,134,150,1344],"GSH":[2488,514,737,4279],"GAHD":[1995,616,507,3483],"GSHO":[965,263,484,2313],"GNHO":[2224,2078,1978,8762],"GNH":[4413,3846,2978,15300],"GSMU":[94,17,139,322],"GBMU":[226,107,199,728],"GBHU":[830,763,203,2201],"GAHU":[2549,2192,889,7201],"GNHD":[616,388,310,1794],"GSMD":[219,56,130,650],"GALU":[20,0,54,78],"GNHF":[107,62,89,307],"GAHF":[162,104,138,523],"GSHU":[253,111,85,563],"GNHU":[1466,1318,601,4437],"GBMD":[69,36,93,285],"GBHD":[114,94,47,345],"GBHF":[50,36,31,157]},"20261230":{"HBLO":[35,7,256,367],"HBL":[55,20,542,640],"HB":[1836,1404,1481,5637],"HALO":[131,70,1378,1723],"HAL":[224,137,2843,3197],"HA":[5869,4418,7619,22542],"HBMO":[345,246,494,1663],"HBM":[599,364,766,2525],"HAMO":[1407,1025,2628,7472],"HAM":[2236,1502,3920,11176],"HBMU":[100,40,76,298],"HAMU":[327,130,361,1319],"HBHU":[635,520,59,1166],"HBH":[1182,1020,173,2472],"HAHU":[1463,1235,271,3198],"HAH":[3409,2779,856,8169],"HBMF":[140,70,188,520],"HAMF":[403,261,854,1999],"HBHO":[497,453,103,1161],"HAHO":[1464,1275,508,4028],"HAHF":[56,39,19,152],"HBHD":[28,33,4,105],"HAHD":[426,230,58,791],"HBLF":[19,13,282,271],"HALF":[92,67,1447,1461],"HAMD":[99,86,77,386],"HNHO":[712,738,326,2299],"HNH":[1654,1576,556,4611],"HN":[3301,2748,5658,14851],"HNHD":[195,149,40,407],"HNMO":[959,728,1946,5260],"HNM":[1481,1070,2901,7835],"HNHU":[722,665,182,1800],"HNMF":[256,182,630,1372],"HNLO":[95,54,1070,1269],"HNL":[166,102,2201,2405],"HNHF":[25,24,8,105],"HNMD":[50,72,60,259],"HNLF":[71,48,1118,1126],"HNMU":[216,88,265,944],"HSMO":[103,51,188,549],"HSM":[156,68,253,816],"HS":[732,266,480,2054],"HSMF":[7,9,36,107],"HSHO":[255,84,79,568],"HSH":[573,183,127,1086],"HSMD":[35,6,9,83],"HSLO":[1,9,52,87],"HSL":[3,15,100,152],"HSHD":[203,48,14,279],"HSMU":[11,2,20,77],"HSHU":[106,50,30,232],"HSLF":[2,6,47,64],"GNMF":[1701,1092,5707,9878],"GNM":[7738,5281,21368,44389],"GN":[15114,11011,55928,88054],"GAMF":[2715,1565,8335,15038],"GAM":[12452,7493,31223,67787],"GA":[26920,17026,80384,136744],"GNMO":[5202,3693,14386,30583],"GAMO":[8254,5184,20995,46597],"GSMO":[773,347,1819,4538],"GSM":[1233,501,2661,6490],"GS":[4013,1210,5474,13234],"GNLO":[1187,804,11787,12502],"GNL":[2571,1477,31447,27512],"GALO":[1764,999,16402,17775],"GAL":[3765,1855,44067,38999],"GNLF":[1372,667,19603,14937],"GALF":[1975,847,27581,21101],"GBMF":[867,395,2066,4217],"GBM":[3481,1711,7194,16908],"GB":[7793,4805,18982,35456],"GBLF":[532,147,6826,5259],"GBL":[1044,293,10590,9481],"GSLO":[74,51,864,1078],"GSL":[150,85,2030,2006],"GNMD":[290,290,480,1554],"GAMD":[595,399,740,2651],"GBLO":[503,144,3751,4195],"GSMF":[147,78,562,943],"GBHO":[1689,1375,846,5227],"GBH":[3268,2801,1198,9067],"GAHO":[5105,3939,3407,16883],"GAH":[10703,7678,5094,29958],"GBMO":[2279,1144,4790,11476],"GSLF":[71,33,1152,905],"GNMU":[545,206,795,2374],"GAMU":[888,345,1153,3501],"GSHD":[1362,203,177,1657],"GSH":[2630,624,783,4738],"GAHD":[2288,909,588,4245],"GSHO":[1002,295,501,2454],"GNHO":[2414,2269,2060,9202],"GNH":[4805,4253,3113,16153],"GSMU":[94,17,139,322],"GBMU":[249,122,219,805],"GBHU":[1316,1180,236,3006],"GAHU":[3116,2706,938,8215],"GNHD":[735,510,338,1982],"GSMD":[219,59,141,687],"GALU":[21,0,57,80],"GNHF":[116,66,99,327],"GAHF":[194,124,161,615],"GSHU":[260,118,86,567],"GNHU":[1540,1408,616,4642],"GBMD":[86,50,119,410],"GBHD":[191,196,73,606],"GBHF":[72,50,43,228]}}
 const good=x=>Number.isFinite(x)&&x>0, finite=Number.isFinite
 const fmt=(x,n=2)=>finite(x)?x.toLocaleString('en-US',{minimumFractionDigits:n,maximumFractionDigits:n}):'—'
 const sign=x=>(x>0?'+':'')+fmt(x,1)+'%'
 const date=d=>String(d).replace(/^(\d{4})(\d{2})(\d{2})$/,'$1/$2/$3')
 const reg={B:'多頭',S:'空頭',N:'中性',A:'未分市況'}
 const vol={L:'低波動',M:'中波動',H:'高波動'}
 const move={U:'前段急漲',D:'前段急跌',F:'窄幅整理',O:'其他走勢'}
 const eps=1e-8,scenes=['up','down','flat'],names=['起漲','跌落','盤整']
 const allowed=s=>/^[1-9]\d{3}$/.test(s)
 const price=x=>good(x)?fmt(x):'待確認'
 const isDay=d=>Number.isInteger(d)&&d>=20000101&&d<=20991231
 // 2026 年交易日序列中的平日休市，含 12/25。2027 年沿用共用行事曆。
 const closed26=new Set([101,212,213,216,217,218,219,220,227,403,406,501,619,710,925,928,1009,1023,1026,1225])
 const inSeq=(a,b)=>{
   if(!isDay(a)||!isDay(b)||b<=a)return false
   const t=Date.parse(date(a).replaceAll('/','-')),end=Date.parse(date(b).replaceAll('/','-'))
   if(!finite(t)||!finite(end)||end-t>18*86400000)return false
   for(let i=t+86400000;i<end;i+=86400000){
     const dt=new Date(i),day=+dt.toISOString().slice(0,10).replaceAll('-','')
     if(Math.floor(day/10000)===2026&&closed26.has(day%10000))continue
     if(window.M8Track?.isSession?.(day)??(dt.getUTCDay()%6!==0))return false
   }
   return true
 }
 function stock(rows){
   if(rows?.length<21||!Array.isArray(rows))return null
   const b=rows.slice(-21),q=b[20];let tr=0
   for(const [i,x] of b.entries()){
     if(![x.h,x.l,x.c].every(good)||x.h<x.c||x.l>x.c)return null
     if(!i)continue
     const prev=b[i-1].c
     if(!inSeq(b[i-1].d,x.d)||x.breakBefore||Math.abs(x.c/prev-1)>.115||good(x.prev)&&Math.abs(x.prev-prev)>.005)return null
     if(i>=7)tr+=Math.max(x.h-x.l,Math.abs(x.h-prev),Math.abs(x.l-prev))/prev
   }
   const a=b.map(x=>x.c),p=a.slice(0,-1),v=b.every(x=>good(x.v))?q.v*20/b.slice(0,-1).reduce((s,x)=>s+x.v,0):null
   return {date:q.d,c:q.c,high:null,low:null,top:Math.max(...p),bottom:Math.min(...p),
     vol:v,r20:100*(q.c/a[0]-1),atr:tr*100/14,width:100*(Math.max(...a)/Math.min(...a)-1),hot:null}
 }
 function market(rows,d){
   const i=rows?.findIndex(r=>r.d===d)??-1
   if(i<60)return null
   for(let j=i-60;j<=i;j++)if(!good(rows[j].c)||j>i-60&&!inSeq(rows[j-1].d,rows[j].d))return null
   return (rows[i].c/rows[i-60].c-1)*100
 }
 function sample(s,f,index){
   const zone=finite(index)?index>8?'B':index< -8?'S':'N':'A'
   const end=Object.keys(ref).filter(d=>+d<=f?.date).at(-1)
   if(!end||!allowed(s)||![f.atr,f.r20,f.width].every(finite)||f.atr<0||f.width<0)return {zone}
   const heat=f.hot===true?'H':'G'
   const v=f.atr>=4-eps?'H':f.atr<=2+eps?'L':'M'
   const m=f.r20>=15-eps?'U':f.r20<=-15+eps?'D':f.width<=12+eps&&Math.abs(f.r20)<=3+eps?'F':'O'
   for(const key of [v+m,v,'']){
     const a=ref[end][heat+zone+key]
     if(!a)continue
     const n=a.reduce((x,y)=>x+y),rate=a.map(x=>fmt(x*100/n,1)+'%')
     return {zone,end,n,rate,a,heat,v,m,key}
   }
   return {zone}
 }
 function basis(cfg){
   const {s,analysis:a,tri,daily,cut}=cfg
   const q=a.q,raw=tri?.rows?.[s],complete=good(cut)?cut:0
   const use=raw&&raw.date===tri.date&&isDay(raw.date)&&raw.date<=complete&&good(raw.c)&&
     (!q||q.d<raw.date||q.d===raw.date&&Math.abs(q.c-raw.c)<.005)
   const valid=q&&isDay(q.d)&&q.d<=complete&&good(q.c)
   const pick=a.savedPick&&a.day<=complete&&isDay(a.day)&&good(a.savedPick.c)?a.savedPick:null
   const f=use?raw:valid?stock(a.rows):null
   const d=use?raw.date:valid?q.d:pick?a.day:null,c=use?f.c:valid?q.c:pick?.c
   const ix=d&&tri?.date===d&&finite(tri.market)?tri.market:market(daily?.rows,d)
   const group=sample(s,f,ix)
   const hi=use?f.high:valid?(f||a.original)&&a.high?.x:pick?.high
   const lo=use?f.low:valid?(f||a.original)&&a.low?.x:pick?.low
   const box=good(hi)&&good(lo)&&hi>lo
   const high=box?hi:f?.top,low=box?lo:f?.bottom
   const band=good(high)&&good(low)&&high>low
   return {s,d,c,ix,group,f,high:band?high:null,low:band?low:null,box,band,stale:!!d&&d<complete}
 }
 function explain(b){
   const {f,d,group:g,ix}=b
   if(!g.n)return !allowed(b.s)?'此統計僅涵蓋台股普通股。':!d?'等待完整日線，暫不估算比例。':f?'缺少當時可用的歷史對照。':'需要 21 根連續有效日 K，遇缺報或價格斷點暫停比較。'
   const match=[g.heat==='H'?'熱門股':'全市場抽樣',reg[g.zone],g.key?vol[g.v]:'',g.key.length===2?move[g.m]:''].filter(Boolean).join(' ・ ')
   const rank=f.rank&&f.hot!=null?'近 20 日成交額排名第 '+fmt(f.rank,0)+'，'+(f.hot?'符合':'未達')+'熱門門檻。':'交易熱度未核實，採全市場抽樣。'
   return '<b>'+match+'</b><p>統計截止 '+date(g.end)+'，只算已走完 20 個交易日的樣本。'+(g.key.length<2?'細分樣本不足，已放寬至上列條件。':'')+'</p>'+
   '<p>'+rank+'熱門須近 20 日估計成交額排前 20%、當日至少 5,000 萬元，量比達 1.5 倍。</p>'+
   '<p>'+(finite(ix)?'加權 60 日 '+sign(ix)+'，超過 +8% 為多頭、低於 −8% 為空頭。':'缺同日加權 60 日資料，未分多空。')+'近 14 日平均真實波幅 '+fmt(f.atr)+'%，達 4% 為高、2% 以下為低。20 日漲跌達到 ±15% 為急漲跌。</p>'+
   '<p>起漲 '+fmt(g.a[0],0)+' 次、跌落 '+fmt(g.a[1],0)+' 次。從觀察日收盤算，之後 20 日先有收盤漲達 15%，且期末仍漲至少 10% 才算起漲。跌落反向計算。</p>'+
   '<p>盤整 '+fmt(g.a[2],0)+' 次。含觀察日的 21 個收盤最高較最低不超過 12%，期末變動在 ±3% 內。其餘 '+fmt(g.a[3],0)+' 次，含漲跌未達標與折返。樣本可能同時受大盤影響，比例不代表個股勝率。</p>'
 }
 function state(b,p){
   if(!b.band||!good(p))return null
   return p>b.high?'up':p<b.low?'down':'flat'
 }
 function advice(b,k){
   const {high:h,low:l,band,group:g,f}=b
   const risk=g.v==='H'?'高波動時，反彈也可能再破底。':g.zone==='S'?'空頭破底可能延續，慎防接刀。':'回到區間內，留意假跌破。'
   if(k==='wait')return '點選各方向查看條件，價位確認前先不判定方向。'
   if(k==='up')return (band?'收盤站上 '+price(h)+' 後要守住，跌回就要防假突破。':'等壓力確認後，觀察收盤能否站穩。')+(g.m==='U'?'前段已急漲，留意追高風險。':g.zone==='S'?'空頭反彈容易折返。':'放量本身不代表方向。')
   if(k==='down')return (band?'收盤跌破 '+price(l)+' 轉弱，收復後再評估。':'先等支撐確認，留意破底後能否收復。')+risk
   return (band?'守在 '+price(l)+'–'+price(h)+' 之間才看區間，收盤越界就重評。':'等上下緣都確認，再看是否反覆折返。')+(g.v==='H'?'高波動，不宜先假設會回箱。':g.m==='F'?'留意價差能否抵掉交易成本。':f?'落在區間內仍不足以確認盤整。':'')
 }
 function describe(b,p){
   if(!b.band)return '區間待確認'
   if(p===b.high)return '測試上緣'
   if(p===b.low)return '測試下緣'
   return p>b.high?'高於上緣':p<b.low?'低於下緣':'區間內'
 }
 function watch(b,p,k,live){
   const {high:h,low:l,group:g}=b
   if(!b.band||!good(p))return advice(b,'wait')
   const n=g.v==='H'?'波動大，留意快速折返。':g.zone==='S'?'大盤偏空，留意反彈後再破底。':'放量本身不代表方向。'
   if(k==='up')return (live?'盤中越過 ':'收盤已越過 ')+price(h)+'，跌回上緣要防假突破。'+n
   if(k==='down')return (live?'盤中失守 ':'收盤已失守 ')+price(l)+'，先看能否收復。'+n
   const hi=(h/p-1)*100,lo=(1-l/p)*100,near=hi<lo?'上緣':'下緣'
   const proximity=Math.min(hi,lo)
   return (proximity<.005?'正在測試'+near:'距'+near+' '+fmt(proximity,1)+'%')+'。'+(g.v==='H'?'波動大，別預設碰到邊界就會折返。':g.m==='F'?'原有整理區若失守，避免繼續低接。':'仍在區間內，尚不能確認會持續盤整。')
 }
 function signal(el,x){
   const b=el._basis
   if(!b)return
   const live=x&&x.ok&&!b.stale&&b.d&&x.day>=b.d&&good(x.price)&&
     (x.day===b.d?x.final&&Math.abs(x.price-b.c)<.005:inSeq(b.d,x.day))&&(!good(x.ref)||x.day===b.d||Math.abs(x.ref-b.c)<.005)
   const quote=live?x.price:b.c
   const signal=el.querySelector('.triSignal')
   const line=live?(x.final?'收盤 ':'盤中 ')+x.stamp+'  ·  '+price(quote)+'　'+describe(b,quote)+(x.final?'':'，待收盤'):
      b.d?(b.stale?'舊資料 · ':'')+(b.stale?date(b.d):date(b.d).slice(5))+' 收盤 '+price(b.c)+'　'+describe(b,b.c):'等待完整收盤資料'
   if(signal.textContent!==line)signal.textContent=line
   signal.dataset.mode=live?x.final?'close':'live':b.stale?'old':'daily'
   const risk=el.querySelector('.triRisk')
   const warning=x?.ok&&b.d&&x.day>b.d&&!live?'基準日或參考價不符，暫停即時比較。':!b.d?'':!live&&x?.paused?'即時判讀暫停，沿用收盤。':''
   if(risk.textContent!==warning)risk.textContent=warning
   const k=el._choice||'auto',key=k+':'+quote+':'+live+':'+!!x?.final
   if(key!==el._active){
     el._active=key
     el.querySelectorAll('[data-scene]').forEach(n=>n.setAttribute('aria-pressed',String(n.dataset.scene===k)))
     el.querySelector('.triNote').textContent=k==='auto'?watch(b,quote,state(b,quote),live&&!x.final):advice(b,k)
   }
 }
 function render(el,cfg){
   if(!el||!cfg||!/^\d{4,6}[A-Z]?$/.test(cfg.s))return
   el.dataset.symbol=cfg.s
   const b=basis(cfg),{d,f,group:g}=b
   const fingerprint=JSON.stringify([b,!b.group.n&&cfg.busy])
   if(el._fingerprint===fingerprint)return
   const saved=el._basis?.s===b.s?el._choice:null
   el._choice=saved;el._basis=b;el._active=null;el._fingerprint=fingerprint
   const source=g.heat==='H'?'熱門股':g.n?'全市場':''
   const summary=g.n?[source,vol[g.v], '近20日 '+sign(f.r20),good(f.vol)?'量比 '+fmt(f.vol,1)+' 倍':''].filter(Boolean).join('  ·  '):cfg.busy?'載入日線中…':explain(b)
   const risk=[g.m==='U'?'留意追高':'防假突破',g.zone==='S'?'防持續破底':'防跌勢延續',g.v==='H'?'防急漲急跌':'防區間失守']
   const cards=names.map((n,i)=>'<button type="button" data-scene="'+scenes[i]+'" aria-pressed="false" aria-controls="triNote"><span>'+n+'</span><strong>'+(g.n?g.rate[i]:'—')+'</strong><small>'+
     (i===0?(b.band?(b.c>b.high?'守住 ':'站上 ')+price(b.high):'看壓力'):i===1?(b.band?(b.c<b.low?'失守 ':'跌破 ')+price(b.low):'看支撐'):b.band?'守住區間':'等區間')+'</small><em>'+risk[i]+'</em></button>').join('')
   el.innerHTML='<div class="triHead"><h2>三向分析 <small>'+b.s+'</small></h2><span data-zone="'+g.zone+'">'+(g.zone==='A'?'大盤待核':'大盤'+reg[g.zone])+'</span></div>'+
    '<div class="triSignal"></div><div class="triRisk"></div><div class="triBasis">'+summary+'</div>'+
    '<div class="triCaption">'+(g.n?'歷史後續 20 日 · '+fmt(g.n,0)+' 次':'歷史樣本不足')+(g.n?'<span>其他 '+g.rate[3]+'</span>':'')+'</div>'+
    '<div class="triRates" role="group" aria-label="點選查看各情境風險">'+cards+'</div>'+
    '<p class="triNote" id="triNote"></p>'+
    '<div class="triFoot">'+(b.band?(b.box?'日 K 箱型':'前 20 日收盤區間'):'價位待確認')+(d?' · '+date(d).slice(5)+' 收盤基準':'')+'</div>'+
    (g.n?'<details><summary>如何判讀這些比例？</summary>'+explain(b)+'</details>':'')
   el.onclick=e=>{
     const key=e.target.closest('button[data-scene]')?.dataset.scene
     if(!scenes.includes(key))return
     el._choice=el._choice===key?null:key
     signal(el,el._last)
   }
   if(el._last?.s!==b.s)el._last=null
   signal(el,el._last)
 }
 function pulse(host,x){
   const el=host?.nextElementSibling
   if(el?.id!=='bTri'||el.dataset.symbol!==x.s)return
   el._last=x;signal(el,x)
 }
 window.M8Tri=Object.freeze({render,pulse,sample})
})()
