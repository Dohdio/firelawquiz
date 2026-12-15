'use strict'
const $=id=>document.getElementById(id)
function hwp(bytes){
 if(/<HWPML\b/i.test(new TextDecoder().decode(bytes.slice(0,1024)))){
  const xml=new DOMParser().parseFromString(new TextDecoder().decode(bytes),'application/xml')
  if(xml.querySelector('parsererror'))throw Error('HWPML 해석 실패')
  return Array.from(xml.querySelectorAll('BODY P'),p=>p.textContent.trim()).join('\n')
 }
 const doc=CFB.read(bytes,{type:'array'})
 const header=CFB.find(doc,'FileHeader').content
 if(header[36]&6)throw Error('암호 또는 배포용 문서')
 const paragraphs=[]
 for(const path of doc.FullPaths.filter(p=>/BodyText\/Section\d+$/.test(p)).sort((a,b)=>a.localeCompare(b,'en',{numeric:true}))){
  let b=CFB.find(doc,path).content
  if(header[36]&1)b=fflate.inflateSync(b)
  const v=new DataView(b.buffer,b.byteOffset,b.length)
  for(let i=0;i+4<=b.length;){
   const rec=v.getUint32(i,true);i+=4
   let size=rec>>>20
   if(size===4095){size=v.getUint32(i,true);i+=4}
   if(i+size>b.length)throw Error('손상된 HWP')
   if((rec&1023)===67){
    let s=''
    for(let j=i;j+1<i+size;j+=2){
     const c=v.getUint16(j,true)
     if(c>=32)s+=String.fromCharCode(c)
     else {s+=' ';if((c>=1&&c<=9)||c===11||c===12||(c>=14&&c<=23))j+=14}
    }
    paragraphs.push(s)
   }
   i+=size
  }
 }
 return paragraphs.join('\n')
}
async function extract(file){
 const b=new Uint8Array(await file.arrayBuffer()),ext=file.name.split('.').pop().toLowerCase()
 if(ext==='hwp')return hwp(b)
 if(ext==='pdf'){
  const pdf=await pdfjsLib.getDocument({data:b,isEvalSupported:false}).promise
  try{
   let s=''
   for(let i=1;i<=pdf.numPages;i++){
    const page=await pdf.getPage(i)
    for(const item of (await page.getTextContent()).items)s+=item.str+(item.hasEOL?'\n':'')
    s+='\n'
   }
   return s
  }finally{await pdf.destroy()}
 }
 if(['hwpx','docx'].includes(ext)){
  const zip=fflate.unzipSync(b,{filter:f=>/^(word\/document|Contents\/section\d+)\.xml$/i.test(f.name)})
  return Object.keys(zip).sort((a,b)=>a.localeCompare(b,'en',{numeric:true})).map(k=>{
   const xml=new DOMParser().parseFromString(fflate.strFromU8(zip[k]),'application/xml')
   return Array.from(xml.getElementsByTagNameNS('*','p'),p=>Array.from(p.getElementsByTagNameNS('*','t'),t=>t.textContent).join('')).join('\n')
  }).join('\n')
 }
 try{return new TextDecoder('utf-8',{fatal:true}).decode(b)}catch{return new TextDecoder('euc-kr').decode(b)}
}
const subjects=[
 ['기본법','소방기본법'],
 ['화재조사법','소방의 화재조사에 관한 법률','소방화재조사법'],
 ['공사업법','소방시설공사업법'],
 ['시설법','소방시설 설치 및 관리에 관한 법률','소방시설법'],
 ['예방법','화재의 예방 및 안전관리에 관한 법률','화재예방법'],
 ['위험물법','위험물안전관리법']
].map(([label,family,...aliases])=>({label,family,key:family.replace(/\s/g,''),aliases:[label,family,...aliases].map(s=>s.replace(/\s/g,''))}))
function classify(name){
 const raw=name.normalize('NFC').replace(/\.[^.]+$/,'').replace(/_/g,' ').trim()
 const title=raw.replace(/^(?:\d+[. )-]+|\[\d+\]\s*)/,'')
  .replace(/\s*[\[(（](?:법률|대통령령|[가-힣]+부령|총리령|제\s*\d+호|시행\s*\d|\d{8}|\d+\s*\)).*$/,'')
  .replace(/\s*[- ]?\d{4}[. -]?\d{2}[. -]?\d{2}.*$/,'')
  .replace(/[「」]/g,'').replace(/\s+/g,' ').trim()
 const normalized=title.replace(/\s*\((시행령|시행규칙)\)$/,' $1')
 const suffix=normalized.match(/시행\s*(규칙|령)$/)
 const base=normalized.replace(/시행\s*(규칙|령)$/,'').trim()
 const subject=subjects.find(s=>s.aliases.includes(base.replace(/\s/g,'')))
 const tier=suffix?'시행'+suffix[1]:/[(（]대통령령/.test(raw)?'시행령':/[(（](?:[가-힣]+부령|총리령)/.test(raw)?'시행규칙':/법(?:률)?$/.test(base)||/[(（]법률/.test(raw)?'법률':'기타'
 if(subject)return {family:subject.family,key:subject.key,tier}
 const family=tier==='기타'||!base?'기타 자료':base
 return {family,tier,key:family.replace(/\s/g,'').replace(/[ㆍ·]/g,'·')}
}
function questions(text,info){
 if(/제1조\s*\(목적\)/.test(text)){
  const law=lawQuestions(text,info)
  if(law.length||law.passages.length)return law
 }
 const lines=text.replace(/\r/g,'').replace(/([가-힣]다\.)/g,'$1\n').split(/\n|(?<=[.!?])\s+/)
 const rows=[]
 for(let line of lines){
  line=line.replace(/\s+/g,' ').trim()
  if(line.length<9||line.length>250)continue
  const tokens=[...line.matchAll(/\d+(?:[.,]\d+)*|[A-Za-z]{2,}|[가-힣]{2,}/g)]
  const choices=[]
  for(const m of tokens){
   let word=m[0].replace(/(에서는|으로는|에서|으로|이다|은|는|이|가|을|를|의|에|와|과|도)$/,'')
   if(/^\d/.test(word)|| (word.length>=2&&!/(다|하는|되는|있는|대한|위한|한다|그리고|하지만|것이|통해)$/.test(word)))choices.push({word,pos:m.index})
  }
  const pick=choices.find(c=>/^\d/.test(c.word))||choices.find(c=>line.slice(c.pos+c.word.length).startsWith('이다'))||choices[0]||{word:tokens[0]?.[0],pos:tokens[0]?.index}
  if(pick.word)rows.push({line,...pick})
 }
 return rows
}
let folder,cache=new Map(),busy=false,deck=[],current,mode=0,total=0,right=0,done=false
const random=a=>a[Math.floor(Math.random()*a.length)]
let verdictTimer,scrollFrame,scrollTimer
// Persistent point records. The previous recall:v1 keys stay independent.
const progressKey='firelaw:points:v1'
let records={},storageOK=true,turn=0
const recent=new Map()
try{
 const saved=JSON.parse(localStorage.getItem(progressKey)||'{}')
 if(!saved||typeof saved!=='object'||Array.isArray(saved))throw Error()
 records=saved
}catch{storageOK=false}
function saveProgress(){
 if(storageOK)try{localStorage.setItem(progressKey,JSON.stringify(records))}catch{storageOK=false}
 renderProgress()
}
function studyMatch(r){
 if(!r.id)return !$('gradeFilter').value&&!$('reviewFilter').value
 if($('gradeFilter').value&&r.rank!==$('gradeFilter').value)return false
 const h=records[r.id]
 switch($('reviewFilter').value){
  case 'past':return !!r.papers?.length
  case 'new':return !h?.tries
  case 'miss':return h?.misses>0&&h.streak<2
  case 'weak':return h?.pending||h?.misses>=2&&h.streak<3
  case 'due':return h?.due<=Date.now()
  default:return true
 }
}
function renderProgress(){
 const stats=new Map()
 let available=0
 for(const [name,f] of cache){
  const family=f.info.family
  if(!stats.has(family))stats.set(family,{n:0,done:0,tries:0,hits:0,miss:0,due:0})
  const s=stats.get(family),scope=inScope([name,f])
  for(const r of f.rows){
   if(scope&&studyMatch(r))available++
   if(!r.id)continue
   const h=records[r.id]
   s.n++
   if(h?.tries){
    s.done++;s.tries+=h.tries;s.hits+=h.hits
    if(h.misses&&h.streak<2)s.miss++
   }
   if(h?.due<=Date.now())s.due++
  }
 }
 $('studyCount').textContent=available.toLocaleString('ko-KR')+'개 · 유형 적용 전'
 $('progressRows').replaceChildren()
 for(const [name,s] of stats){
  const row=piece('tr','')
  for(const v of [name,s.done+'/'+s.n,s.n-s.done,s.tries?Math.round(s.hits/s.tries*100)+'%':'—',s.miss,s.due])row.append(piece('td','',String(v)))
  $('progressRows').append(row)
 }
 $('storageWarning').hidden=storageOK
 if($('notebook').open)renderNotebook()
}
function renderNotebook(){
 const box=$('mistakes'),notes=[]
 box.replaceChildren()
 for(const [name,file] of [...cache].filter(inScope)){
  for(const r of file.rows){
   if($('gradeFilter').value&&r.rank!==$('gradeFilter').value)continue
   const h=records[r.id]
   if(h?.misses||h?.pending)notes.push({r,h,family:file.info.family})
  }
 }
 notes.sort((a,b)=>Number(b.h.pending)-Number(a.h.pending)||b.h.misses-a.h.misses)
 for(const {r,h,family} of notes){
  const note=document.createElement('details')
  const status=h.pending?'재확인':h.streak>=2?'복습 완료':'오답 '+h.misses+'회'
  note.append(piece('summary','',status+' · '+family+' '+r.ref))
  const body=piece('p','')
  emphasize(body,r.line,r.word)
  note.append(body)
  if(r.schedule)note.append(scheduleTable(r.schedule))
  note.append(piece('p','reasonTip',r.tip||''),piece('small','',h.hits+' / '+h.tries+'회 정답 · 다음 복습 '+new Date(h.due).toLocaleString('ko-KR')))
  box.append(note)
 }
 if(!notes.length)box.textContent='이 범위에 오답 기록이 없습니다.'
}
$('notebook').ontoggle=()=>{if($('notebook').open)renderNotebook()}
function remember(group,ok,individual=null){
 const ids=new Set()
 group.forEach((r,i)=>{
  if(!r.id||ids.has(r.id))return
  ids.add(r.id)
  const h=records[r.id]??={tries:0,hits:0,misses:0,streak:0}
  const result=individual?individual[i]:ok
  // A wrong combined answer does not identify every mistaken statement.
  if(!individual&&!ok&&group.length>1){
   h.pending=true;h.due=Date.now()+600000;return
  }
  h.pending=false;h.tries++
  if(result){h.hits++;h.streak++}else{h.streak=0;h.misses++}
  const days=[1,3,7,14,30,60][Math.min(5,h.streak-1)]
  h.due=Date.now()+(result?days*86400000:600000)
 })
 saveProgress()
 if($('reviewFilter').value){activeRows=null;groupCycle=[]}
}
function priority(r){
 const h=records[r.id]
 const rank=({S:4,A:2.5,B:1.5,C:1})[r.rank]||1
 const due=h?.due<=Date.now()
 return rank*(due?4:1)*(1+Math.min(4,h?.misses||0))/(1+(h?.streak||0)*(due ? .25 : 2))
}
function courseDeck(rows){
 return rows.map(r=>({r,key:-Math.log(Math.random()||Number.MIN_VALUE)/priority(r)}))
  .sort((a,b)=>b.key-a.key).map(x=>x.r)
}
function nextStudy(rows,format){
 const pool=testDeck(rows,format)
 if(!pool.length)return null
 const ids=new Set(pool.map(r=>r.id))
 let queue=deck[format]||[]
 if($('reviewFilter').value)queue=queue.filter(r=>ids.has(r.id))
 if(!queue.length)queue=courseDeck(pool)
 deck[format]=queue
 // Three guaranteed coverage slots to one adaptive review slot.
 const eligible=pool.filter(r=>r.line!==previousLine&&turn-(recent.get(r.id)??-100)>Math.min(5,pool.length-1)&&
  (records[r.id]?.due<=Date.now()||r.rank==='S'&&(!records[r.id]||!records[r.id].streak)))
 let r
 if(turn%4===3&&eligible.length)r=courseDeck(eligible).pop()
 else{
  for(let i=0;i<queue.length-1&&queue.at(-1).line===previousLine;i++)queue.unshift(queue.pop())
  r=queue.pop()
  if(r.line===previousLine&&pool.some(x=>x.line!==previousLine)){
   const alternate=pool.find(x=>x.line!==previousLine)
   queue.push(r);r=alternate
  }
 }
 return r
}
function trackShown(group){
 turn++
 for(const r of group)if(r.id)recent.set(r.id,turn)
 previousLine=group[0].line
}
for(const id of ['gradeFilter','reviewFilter'])$(id).onchange=()=>{resetDeck();renderProgress()}
$('clearStudy').onclick=()=>{
 if(!confirm('누적 포인트 기록과 오답·복습 일정을 삭제할까요? 빈칸 셔플 순서는 유지합니다.'))return
 records={};storageOK=true;saveProgress();resetDeck()
}

function clearVerdict(){
 clearTimeout(verdictTimer)
 clearTimeout(scrollTimer)
 cancelAnimationFrame(scrollFrame)
 $('verdict').hidden=true
}
function showVerdict(ok){
 clearVerdict()
 const badge=$('verdict'),result=$('result')
 const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches
 badge.className=result.className=ok?'hit':'miss'
 badge.textContent=ok?'✓  정답입니다!':'✕  오답입니다'
 badge.hidden=false
 badge.getAnimations().forEach(animation=>animation.cancel())
 if(!reduced){
  badge.animate(ok?
   [{scale:'.85',opacity:0},{scale:'1.06',opacity:1},{scale:'1'}]:
   [0,-6,5,-3,0].map(x=>({translate:x+'px 0'})),{duration:320,easing:'ease-out'})
 }
 verdictTimer=setTimeout(()=>{badge.hidden=true},1150)
 $('next').textContent='다음 문제 →'
 $('next').focus({preventScroll:true})
 scrollFrame=requestAnimationFrame(()=>{
  const rect=result.getBoundingClientRect()
  const inset=Math.max(16,Math.min(innerHeight*.14,80))
  const top=rect.height>innerHeight-2*inset?inset:(innerHeight-rect.height)/2
  const start=scrollY,delta=rect.top-top
  const begin=performance.now()
  let previous=start
  function step(){
   if(Math.abs(scrollY-previous)>2)return
   const progress=reduced?1:Math.min(1,(performance.now()-begin)/320)
   window.scrollTo({top:start+delta*(1-(1-progress)**3),behavior:'instant'})
   previous=scrollY
   if(progress<1)scrollTimer=setTimeout(step,16)
  }
  step()
 })
}
function piece(tag,style,text=''){
 const node=document.createElement(tag)
 node.className=style
 node.textContent=text
 return node
}
function emphasize(node,text,word){
 // Match literal document text, including units, without interpreting markup.
 const plain=word.replace(/[.。]$/,'')
 const terms=text.includes(plain)?[plain]:targets(plain,true)
 const ranges=[]
 for(const term of terms){
  if(!term)continue
  for(let at=text.indexOf(term);at!==-1;at=text.indexOf(term,at+term.length)){
   if(/^\d/.test(term)&&/\d/.test(text[at-1]))continue
   if(/\d$/.test(term)&&/\d/.test(text[at+term.length]))continue
   ranges.push([at,at+term.length])
  }
 }
 let offset=0
 for(const [start,end] of ranges.sort((a,b)=>a[0]-b[0]||b[1]-a[1])){
  if(start<offset)continue
  node.append(text.slice(offset,start),piece('strong','keyTerm',text.slice(start,end)))
  offset=end
 }
 node.append(text.slice(offset))
}
function answerHeading(ok,solution){
 const header=piece('div','answerHeading')
 header.append(piece('b',ok?'yes':'no',ok?'✓ 정답입니다!':'✕ 오답입니다'),piece('strong','yes','정답  '+solution))
 $('result').replaceChildren(header)
}
function scheduleTable({title,labels,values,index}){
 const table=piece('table','schedule')
 table.createCaption().textContent=title
 const head=table.createTHead().insertRow()
 const body=table.createTBody().insertRow()
 labels.forEach((label,i)=>{
  const th=piece('th','',label)
  th.scope='col'
  head.append(th)
  const td=body.insertCell()
  if(i===index){
   th.append(' ✓')
   th.className=td.className='asked'
   td.append(piece('strong','keyTerm',values[i]))
  }else if(values[i])td.textContent=values[i]
  else{
   td.textContent='—'
   td.setAttribute('aria-label','별표에 별도 처분 없음')
  }
 })
 return table
}
function explain(row,wrong='',label='',chosen=false){
 const section=piece('section','reason')
 const title=piece('div','point')
 if(label)title.append(piece('b',wrong?'no':'yes',label+(wrong?'  X':'  O')))
 if(row.rank)title.append(piece('span','kind','자체 '+row.rank))
 if(row.papers?.length)title.append(piece('span','kind','공채 논점 '+row.papers.join(' · ')))
 else if(row.exam)title.append(piece('span','kind',row.exam))
 if(row.kind)title.append(piece('span','kind',row.kind))
 if(chosen)title.append(piece('span','picked','내 선택'))
 if(title.childNodes.length)section.append(title)
 const fix=piece('div','correction')
 if(wrong)fix.append(piece('del','no',wrong),'  →  ')
 fix.append(piece('strong','keyTerm',row.word))
 if(row.context)section.append(piece('div','contextLine',row.context))
 if(wrong||label||row.ref)section.append(fix)
 if(row.tip){
  const tip=piece('div','reasonTip')
  emphasize(tip,row.tip,row.word)
  section.append(tip)
 }
 section.append(piece('div','citation',row.ref?'근거  '+(row.family||'')+' '+row.ref:'원문'))
 const source=piece('div','evidence')
 emphasize(source,row.source||row.line,row.word)
 if(row.schedule){
  const original=piece('details','originalRow')
  original.append(piece('summary','','별표 원문 발췌'),source)
  section.append(scheduleTable(row.schedule),original)
 }else section.append(source)
 const file=cache.get(row.name)
 if(file?.seq){
  const link=piece('a','citation','국가법령정보센터 · '+row.name.match(/\((\d{8})\)/)?.[1]+' 시행')
  link.href='https://www.law.go.kr/LSW/lsInfoP.do?lsiSeq='+file.seq
  link.target='_blank';link.rel='noopener';section.append(link)
 }
 $('result').append(section)
}

// Review every generated point once, before it enters the bank.
function refineRows(rows,level){
 const used=new Set()
 for(let i=rows.length-1;i>=0;i--){
  const r=rows[i], {line,pos,word}=r
  const body=line.replace(/^【[^】]*】\s*/,'')
  const title=line.slice(0,line.length-body.length)
  const identity=[r.ref,line,word].join('|')
  const orphan=/^(?:이 경우|그 밖에|다만,|이때|이 경우에는|전단|같은 항)/.test(body)
  const incomplete=/다음 각\s*(호|목)|해당하는 경우에는 다음|각 호와 같다/.test(body)
  const unclear=/^제\d+항(?:제\d+호)?(?:의 규정)?에 (?:따른|따라|의한|의하여) (?:사항|경우|내용|자|사람|기간|조치)(?:은|는|의|을|를|에|이|가| )/.test(body)
  const duplicate=used.has(identity)
  if(duplicate||orphan||incomplete||unclear||!word||pos<0||line.slice(pos,pos+word.length)!==word||
    (!r.focus&&pos<title.length)||(!r.focus&&/\d/.test(word[0])&&/[\d.,]/.test(line[pos-1]))||
    (r.kind==='위임 형식'&&body.includes('“'+word))||
    (r.kind==='의무와 재량'&&/아니하|제외하지|아니 되|원칙으로|규정에 불구하고/.test(body))){
   rows.splice(i,1);continue
  }
  used.add(identity)
  r.level=level
  r.ref=level+' '+r.ref
  const before=line.slice(0,pos),after=line.slice(pos+word.length)
  if(title&&title.includes(word)){r.line=body;r.pos-=title.length}
  r.wrong=[...new Set(r.wrong.filter(w=>w.trim()!==word.trim()&&w.trim()))]
  if(!r.wrong.length){rows.splice(i,1);continue}
  if(r.extra){r.focus=true;r.kind='소방용수시설 설치기준'}
  if(r.kind==='법정 정의'&&/^“[^”]+”의 법정 정의는/.test(r.line))r.focus=true
  r.blank=!before.includes(word)&&!after.includes(word)&&!/\(가\)/.test(line)&&r.wrong.length>=3
  // A modal verb alone is a weak standalone blank. Keep it for true/false and comparison.
  if(r.kind==='의무와 재량')r.blank=false
 }
}

const circled='①②③④',letters='ㄱㄴㄷㄹ',slots='가나다라'
const shortLaw=r=>'「'+r.family+(r.level==='법률'?'':' '+r.level)+'」'
const replaceAt=(r,value)=>r.line.slice(0,r.pos)+value+r.line.slice(r.pos+r.word.length)
function groupsFor(rows){
 const groups=new Map()
 for(const r of rows){
  if(!r.ref||r.quote||r.kind==='기출 논점 비교')continue
  if(!r.focus&&(!['권한 주체','의무와 재량','위임 형식','수치와 기한','신호 구분'].includes(r.kind)||
    r.line.length>145||/제\d+항|같은 조|같은 항|그 경우|이 경우|다음 각|제\d+호|다만/.test(r.line)))continue
  const key=r.name+'|'+r.kind
  if(!groups.has(key))groups.set(key,[])
  if(groups.get(key).some(other=>other.line===r.line||r.table&&other.ref===r.ref))continue
  groups.get(key).push(r)
 }
 return [...groups.values()]
}
function testDeck(rows,format){
 const rich=rows.filter(r=>r.ref)
 if(!rich.length||format===1)return rows
 if(format===2)return rows.filter(r=>!r.ref||r.blank)
 return rich
}
let previousLine='',practiceCycle=[],formatDeck=[],groupCycle=[],pastTopic=''
function chooseFormat(){
 if(mode)return mode
 if(!formatDeck.length)formatDeck=mix([1,2,3,3,2,1])
 return formatDeck.pop()
}
function weightedDeck(pool){
 const hot=mix(pool.filter(r=>r.focus||r.kind==='핵심 비교'))
 const rest=mix(pool.filter(r=>!r.focus&&r.kind!=='핵심 비교'))
 const ordered=[]
 while(hot.length||rest.length){
  if(hot.length)ordered.push(hot.pop())
  for(let n=0;n<2&&rest.length;n++)ordered.push(rest.pop())
 }
 return ordered.reverse()
}
function pickGroup(rows,min,style){
 const key='g'+min+style
 if(groupCycle[key]?.length){
  const list=groupCycle[key]
  if(list.length>1&&list.at(-1)[0].kind===pastTopic)list.unshift(list.pop())
  const group=list.pop()
  pastTopic=group[0].kind
  return group
 }
 const all=groupsFor(rows).filter(g=>g.length>=min)
 let groups=all.filter(g=>g[0].focus)
 if(style==='case'){
  const cases=groups.filter(g=>scenarios[g[0].kind]&&!$('gradeFilter').value&&!$('reviewFilter').value)
  if(cases.length)groups=cases
 }else if(style==='sum'){
  const numeric=groups.filter(g=>g.filter(r=>/^\d+(?:일|년|개월|주|배|명|층|시간|세대|m|mm|cm)$/.test(r.word)).length>=3)
  if(numeric.length)groups=numeric
 }else if(style==='pair')groups=groups.filter(g=>g[0].kind!=='위반행위별 벌칙 및 과태료')
 else groups=all
 if(!groups.length)groups=all.filter(g=>g[0].focus)
 if(!groups.length)return
 groupCycle[key]=[...mix(groups.filter(g=>!g[0].focus)),...mix(groups.filter(g=>g[0].focus))]
 return pickGroup(rows,min,style)
}
function nextPoint(rows,format){
 const pool=testDeck(rows,format)
 if(!deck[format]?.length)deck[format]=weightedDeck(pool.length?pool:rows)
 const batch=deck[format]
 if(batch.length>1&&batch.at(-1).line===previousLine)batch.unshift(batch.pop())
 const r=batch.pop()
 previousLine=r.line
 return r
}
function setPrompt(text,lines=[]){
 const q=$('q')
 q.replaceChildren()
 const parts=text.split(/(옳지 않은|해당하지 않는|틀린 것만)/)
 parts.forEach((s,i)=>q.append(i%2?piece('em','',s):s))
 if(lines.length){
  const panel=piece('div','case')
  for(const line of lines)panel.append(piece('div','',line))
  q.append(panel)
 }
}
function answerOptions({group,tag,prompt,lines,options,correct,notes}){
 trackShown(group)
 current={...group[0],files:[...new Set(group.map(r=>r.name))]}
 $('tag').textContent=tag
 $('src').textContent=shortLaw(current)
 $('next').textContent='건너뛰기 →'
 $('answer').className='choices'
 setPrompt(prompt,lines)
 options.forEach((option,i)=>{
  const el=piece('button','')
  el.append(piece('b','',circled[i]),piece('span','',option))
  el.onclick=()=>{
   if(done)return
   const ok=correct===i
   done=true;total++;if(ok)right++
   $('score').textContent='정답 '+right+' / '+total+'회'
   answerHeading(ok,circled[correct])
   const list=notes(i)
   remember(group,ok,tag==='빈칸 조합'||tag==='사례형 빈칸'?list.map(n=>!n.wrong):null)
   if(!ok&&group.length>1)$('result').append(piece('div','reasonTip','각 지문의 근거를 확인하세요.'))
   if(!['실전 4지선다','핵심 빈칸'].includes(tag)){
    options.forEach((v,k)=>$('result').append(piece('div','reasonTip',circled[k]+' '+v+(k===correct?' ✓':' → '+options[correct]))))
   }
   const shown=new Set()
   if(list.intro){const intro=piece('div','reasonTip',list.intro);intro.style.whiteSpace='pre-line';$('result').append(intro)}
   for(const n of list){
    const row={...n.row}
    if(shown.has(row.tip))row.tip=''
    shown.add(row.tip)
    explain(row,n.wrong||'',n.label,n.chosen)
   }
   for(const [k,b] of Array.from($('answer').children).entries()){
    b.disabled=true
    if(k===correct)b.dataset.grade='hit'
    else if(i===k)b.dataset.grade='miss'
   }
   showVerdict(ok)
  }
  $('answer').append(el)
 })
 return true
}

// Scenario slots are tied to the corresponding source-backed answers, in author order.
const scenarios={
 '소방활동 기록과 조사':[1,2,'소방서에서 보관 문서의 폐기 예정일을 검토 중이다. 소방용수시설·지리조사 결과의 보관기간은 (가)이고, 소방지원활동등 기록지의 보관기간은 (나)이다.','2년','3년'],
 '비상소화장치':[0,1,'비상소화장치 설치를 위한 자재 검수 중이다. 소방호스와 관창에는 (가) 및 제품검사 기준이, 비상소화장치함에는 (나) 및 제품검사 기준이 적용된다.','형식승인','성능인증'],
 '소방업무 계획과 평가':[0,1,'내년도 소방업무 계획의 추진 일정을 짜고 있다. 종합계획을 수립하는 해에 소방청장은 올해 (가)까지 종합계획을 수립하고, 시·도지사는 올해 (나)까지 세부계획을 수립해 제출해야 한다.','10월 31일','12월 31일'],
 '소방지원활동과 생활안전활동':[1,3,'A대는 공연장에서 사고에 대비해 근접 대기하였다. B대는 신고를 받고 낙하 우려가 있는 고드름을 제거하였다. 화재나 재난 등 위급한 상황은 없었다. A대의 활동은 (가), B대의 활동은 (나)에 해당한다.','소방지원활동','생활안전활동'],
 '자체점검 결과 보고와 게시':[0,1,'관리업자가 자체점검을 마쳤다. 관리업자가 관계인에게 결과를 제출할 기한은 점검 종료일부터 (가) 이내이다. 관계인이 관할 소방기관에 결과를 보고할 기한도 점검 종료일부터 계산하며 (나) 이내이다.','10일','15일'],
 '건축허가 동의와 설계 검토':[1,3,'소방서에서 접수한 건축허가 동의요구서와 성능위주설계 신고서에 각각 보완할 부분이 발견되었다. 동의요구서의 보완 기간은 (가) 이내, 성능위주설계 신고서의 첨부서류 보완 기간은 (나) 이내로 정할 수 있다.','4일','7일'],
 '신축 건축물의 성능위주설계':[0,2,'신축할 A아파트와 B업무시설의 성능위주설계 대상 여부를 층수만으로 검토한다. A는 지하층을 빼고 (가) 이상, B는 지하층을 포함해 (나) 이상일 때 층수 기준을 충족한다.','50층','30층'],
 '소방기술심의위원회':[0,2,'중앙소방기술심의위원회는 위원장을 포함해 (가) 이내로 구성한다. 개별 회의는 위원장과 회의마다 위원장이 지정하는 위원 (나)로 구성한다.','60명','6명 이상 12명 이하'],
 '주택과 자동차의 소방시설':[2,4,'주택용소방시설의 설치기준은 (가) 정하고, 차량용 소화기의 설치 또는 비치 기준은 (나) 정한다.','시·도의 조례로','행정안전부령으로'],
 '소방시설업 등록과 변경':[1,2,'보완이 필요 없는 소방시설업 등록신청을 접수하였다. 접수일부터 협회가 심사 결과와 서류를 보내야 하는 기한은 (가) 이내이고, 시·도지사가 등록증과 등록수첩을 발급할 기한은 (나) 이내이다.','7일','15일'],
 '완공검사와 감리업자 선정':[0,1,'신축 업무시설에 대해 완공검사 현장확인 대상 여부를 시행령 제5조제3호만으로 검토한다. 연면적이 (가) 이상이거나 층수가 (나) 이상이면 해당한다.','1만제곱미터','11층'],
 '소방시설공사의 신고와 이행':[0,1,'착공신고를 받은 소방서장은 신고일부터 (가) 이내에 수리 여부를 통지한다. 준공 후 하자보수기간에 하자를 통보받은 공사업자는 (나) 이내에 보수하거나 보수계획을 서면으로 알린다.','2일','3일'],
 '화재조사관 자격과 교육':[3,2,'화재조사관 갑이 전담부서에 처음 배치되었다. 갑은 배치 후 (가) 이내에 첫 의무 보수교육을 받고 이후 (나)마다 교육을 받아야 한다.','1년','2년'],
 '화재감정기관 지정과 감정 결과':[0,2,'지정신청 서류의 보완 기간은 (가) 이내로 정할 수 있다. 지정된 기관이 감정을 마쳤다면 감정 결과는 의뢰한 소방관서장에게 (나) 통보해야 한다.','10일','지체 없이'],
 '화재조사 인력과 기관 지정':[1,2,'화재감정기관 지정을 신청하려는 법인이 전문인력 기준을 검토한다. 자격요건을 충족한 주된 기술인력은 최소 (가), 보조 기술인력은 최소 (나)이 필요하다.','2명','3명'],
 '화재현장 보존과 통제구역':[0,3,'실화 혐의로 수사 대상이 된 화재의 통제구역은 (가)이 설정한다. 인명구조 등 긴급한 사유로 현장 물건을 옮긴 경우 무단 이동 금지 규정에 (나).','관할 경찰서장 또는 해양경찰서장','예외가 인정된다'],
 '검사·평가와 대행기관 신고':[2,3,'안전관리대행기관의 지정사항에 변경이 생겼고 이후 휴업할 예정이다. 변경 사유 발생일부터 (가) 이내에 변경신고를 하고, 휴업 예정일 (나) 전까지 휴업을 신고해야 한다.','14일','1일'],
 '예방규정 작성 대상의 지정수량 배수':[1,2,'같은 종류의 위험물을 보관하는 A옥외저장소와 B옥내저장소가 있다. 예방규정 작성 대상이 되는 최저 저장량은 지정수량을 기준으로 A는 (가), B는 (나)이다.','100배','150배'],
 '제조소등의 신고와 안전관리자 선임':[2,3,'옥외탱크저장소의 안전관리자가 퇴직했다. 관계인은 퇴직일부터 (가) 이내에 후임자를 선임하고, 선임일부터 (나) 이내에 소방본부장 또는 소방서장에게 신고해야 한다.','30일','14일'],
 '소방안전관리 업무와 훈련':[0,1,'소방안전관리자는 소방안전관리업무 수행 기록을 (가) 이상 작성·관리하고 작성일부터 (나)간 보관해야 한다.','월 1회','2년'],
 '화재예방 계획의 연간 일정':[0,1,'소방청장이 다음 해 시행할 화재예방 기본계획을 준비한다. 올해 (가)까지 관계 중앙행정기관의 장과 협의한 후 (나)까지 기본계획을 수립해야 한다.','8월 31일','9월 30일'],
 '화재예방강화지구 관리':[1,2,'소방관서장이 화재예방강화지구 관계인을 대상으로 교육을 계획한다. 이 교육은 (가)이고, 실시하는 경우에는 교육 (나) 전까지 통보해야 한다.','재량사항','10일'],
 '화재예방강화지구의 지정과 관리':[0,1,'화재예방강화지구 지정이 필요한데도 지정권자가 지정하지 않았다. 법 제18조에 따른 지정권자는 (가)이며, 그에게 지정을 요청할 수 있는 사람은 (나)이다.','시·도지사','소방청장']
}
function casePrompt(group){
 const spec=scenarios[group[0].kind]
 if(!spec||$('gradeFilter').value||$('reviewFilter').value)return false
 const [a,b,text,x,y]=spec
 const rows=[group[a],group[b]]
 if(rows[0]?.word!==x||rows[1]?.word!==y)return false
 const wrong=rows.map(r=>random(r.wrong))
 const masks=mix([0,1,2,3])
 const pairs=masks.map(n=>[n&1?wrong[0]:x,n&2?wrong[1]:y])
 return answerOptions({group:rows,tag:'사례형 빈칸',prompt:shortLaw(group[0])+'상 (가), (나)에 들어갈 내용을 순서대로 바르게 연결한 것은?',
 lines:[text],options:pairs.map(p=>p.join('  /  ')),correct:masks.indexOf(0),
 notes:i=>rows.map((row,j)=>({row:{...row,context:row.line},label:'('+slots[j]+')',wrong:row.word===pairs[i][j]?'':pairs[i][j]}))})
}

function multipleBlank(group,sum=false,scenario=false){
 if(scenario&&casePrompt(group))return true
 group=group.filter(r=>r.blank)
 if(group.length<2)return false
 const numeric=group.filter(r=>/^\d+(?:일|년|개월|주|배|명|층|시간|세대|m|mm|cm)$/.test(r.word))
 const size=group.length>=3&&(sum||Math.random()<.55)?3:2
 const chosen=mix(sum&&numeric.length>=size?numeric:group).slice(0,size)
 if(sum&&numeric.length>=size){
  const numbers=chosen.map(r=>parseInt(r.word))
  const answer=numbers.reduce((a,b)=>a+b,0)
  const near=new Set()
  chosen.forEach((r,i)=>r.wrong.forEach(w=>{
   const n=parseInt(w)
   if(Number.isFinite(n)&&n!==numbers[i]&&w.replace(/^\d+/,'')===r.word.replace(/^\d+/,''))near.add(answer-numbers[i]+n)
  }))
  if(near.size>=3){
   const values=[answer,...mix([...near]).slice(0,3)].sort((a,b)=>a-b)
   const lines=chosen.map((r,i)=>'• '+replaceAt(r,'( '+slots[i]+' )'+r.word.replace(/^\d+/,'')))
   return answerOptions({group:chosen,tag:'수치 합산',prompt:shortLaw(chosen[0])+'상 다음 빈칸에 들어갈 숫자의 합으로 옳은 것은?',
    lines,options:values.map(String),correct:values.indexOf(answer),
    notes:()=>{
     const list=chosen.map((row,j)=>({row:{...row,context:row.line},label:'('+slots[j]+')'}))
     list.intro=numbers.join(' + ')+' = '+answer
     return list
    }})
  }
 }
 const truth=chosen.map(r=>r.word)
 const alternatives=chosen.map(r=>random(r.wrong))
 // All columns vary. No position alone identifies the correct option.
 const masks=mix(size===2?[0,1,2,3]:[0,3,5,6])
 const values=masks.map(mask=>truth.map((w,i)=>mask&(1<<i)?alternatives[i]:w))
 const correct=masks.indexOf(0)
 const lines=chosen.map((r,i)=>'• '+replaceAt(r,'( '+slots[i]+' )'))
 return answerOptions({group:chosen,tag:'빈칸 조합',prompt:shortLaw(chosen[0])+'상 다음 빈칸에 들어갈 내용을 순서대로 바르게 나열한 것은?',
  lines,options:values.map(v=>v.join('  /  ')),correct,
  notes:i=>chosen.map((row,j)=>({row:{...row,context:row.line},label:'('+slots[j]+')',wrong:values[i][j]===row.word?'':values[i][j]}))})
}
function singleBlank(row){
 const values=mix([row.word,...mix(row.wrong).slice(0,3)])
 const correct=values.indexOf(row.word)
 return answerOptions({group:[row],tag:'핵심 빈칸',prompt:shortLaw(row)+(row.exactAuthority?' 원문에 명시된 주체 전체를 나타내는 표현은?':'상 빈칸에 들어갈 내용으로 옳은 것은?'),
  lines:[replaceAt(row,'(      )')],options:values,correct,
  notes:i=>{
   const list=[{row,label:circled[correct],chosen:i===correct}]
   list.intro=values.map((v,k)=>k===correct?circled[k]+' '+v+' ✓':circled[k]+' '+v+' → '+row.word).join('\n')
   return list
  }})
}
function multipleStatements(group,style){
 const chosen=mix(group).sort((a,b)=>Number(a.line===previousLine)-Number(b.line===previousLine)).slice(0,4)
 const positive=Math.random()<.5
 const single=style==='single'
 const count=style==='count'
 const exact=random([1,2,3,4])
 const bits=single?1<<Math.floor(Math.random()*4):count?mix([1,2,4,8]).slice(0,exact).reduce((a,b)=>a|b,0):random([3,5,6,9,10,12,7,11,13,14])
 const notes=chosen.map((row,j)=>{
  const valid=Boolean(bits&(1<<j))===positive
  return {row,label:single?circled[j]:letters[j],wrong:valid?'':random(row.wrong)}
 })
 const lines=notes.map(({row,wrong},i)=>(single?'':letters[i]+'. ')+replaceAt(row,wrong||row.word))
 let options,correct
 if(single){options=lines;correct=Math.log2(bits)}
 else if(count){options=['1개','2개','3개','4개'];correct=exact-1}
 else{
  const labels=n=>Array.from(letters).filter((_,j)=>n&(1<<j)).join(', ')
  const masks=mix([bits,...mix([3,5,6,9,10,12,7,11,13,14].filter(n=>n!==bits)).slice(0,3)])
  options=masks.map(labels);correct=masks.indexOf(bits)
 }
 const phrase=positive?'옳은':'옳지 않은'
 const intro=shortLaw(chosen[0])+'상 '+chosen[0].kind+'에 관한 설명으로 '
 const prompt=intro+(single?phrase+' 것은?':count?phrase+' 것은 모두 몇 개인가?':phrase+' 것만을 모두 고른 것은?')
 return answerOptions({group:chosen,tag:single?'실전 4지선다':count?'개수 판단':'보기 조합',prompt,
  lines:single?[]:lines,options,correct,notes:i=>notes.map((n,j)=>({...n,row:{...n.row,context:n.row.line},chosen:single&&i===j}))})
}
function seriesQuestion(rows,format){
 if(format===2){
  if(!practiceCycle.length)practiceCycle=['single','sum','pair','single','case']
  const style=practiceCycle.pop()
  if(style!=='single'){
   const group=pickGroup(rows,2,style)
   if(group)return multipleBlank(group,style==='sum',style==='case')
  }
  return false
 }
 if(format!==3)return false
 const styles=['single','select','sum','single','count','case']
 const next=styles[seriesQuestion.index++%styles.length]
 if(next==='single'&&seriesQuestion.index%6===1)return false
 const group=pickGroup(rows,next==='case'||next==='sum'?2:4,next==='case'||next==='sum'?next:'four')
 if(!group)return false
 if(next==='sum')return multipleBlank(group,true)
 if(next==='case')return multipleBlank(group,false,true)
 return multipleStatements(group,next)
}
seriesQuestion.index=0

let activeRows
// Keep the bank identity and recall key unchanged when supplying a missing condition.
function scopedPoint(r,name,family){
 const row={...r,name,family}
 // A single official may be one of several covered by the collective term.
 if(r.quote&&/^소방관서장(은|에게)$/.test(r.word)){
  row.exactAuthority=true
  row.tip='이 조문은 소방청장, 소방본부장 또는 소방서장을 포괄하는 ‘소방관서장’으로 규정합니다. 특정 기관장만 적은 보기는 원문의 범위를 좁힙니다.'
 }
 if(family==='소방기본법'&&r.ref?.startsWith('법률 제16조의3제1항제')&&r.word==='생활안전활동'){
  const condition='[신고가 접수되었고 화재·재난·재해 등 위급한 상황은 제외함] '
  row.line=condition+r.line
  row.pos+=condition.length
 }
 return row
}
function draw(){
 clearVerdict()
 if($('reviewFilter').value==='due'){activeRows=null;renderProgress()}
 const rows=activeRows??=[...cache].filter(inScope).flatMap(([name,f])=>f.rows.filter(studyMatch).map(r=>scopedPoint(r,name,f.info?.family||'기타 자료')))
 $('answer').replaceChildren();$('result').textContent='';$('next').hidden=!rows.length
 $('score').textContent='정답 '+right+' / '+total+'회'
 if(!rows.length){
  current=null;$('tag').textContent='자료 확인';$('q').textContent='출제할 문장이 없습니다.';$('src').textContent='학습 목록이나 중요도 범위를 넓혀 보세요.';return
 }
 done=false; $('answer').className=''
 let format=chooseFormat()
 if(!mode&&format===3&&(rows.length<4||!testDeck(rows,2).length))format=1
 if(format===2&&!testDeck(rows,2).length){
  if(!mode)format=1
  else{current=null;$('tag').textContent='빈칸';$('q').textContent='선택 범위에 빈칸 4지 문제가 없습니다. OX로 복습하세요.';$('src').textContent='';$('next').hidden=true;return}
 }
 if(rows.length>=4&&seriesQuestion(rows,format))return
 current=rows[0]?.id?nextStudy(rows,format):nextPoint(rows,format)
 if(format===3&&current.ref){
  if(examQuestion(rows))return
  if(!current.blank){
   const eligible=rows.filter(r=>r.blank)
   if(!eligible.length){
    current=null;$('tag').textContent='실전 4지';$('q').textContent='이 범위에는 서로 다른 보기 4개를 구성할 자료가 부족합니다. OX로 복습하세요.';$('src').textContent='';$('next').hidden=true;return
   }
   current=random(eligible)
  }
 }
 if(format!==1&&current.blank)return singleBlank(current)
 trackShown([current])
 const {line,word,pos,name}=current
 const ox=format===1||current.ref&&!current.blank
 const alter=w=>line.slice(0,pos)+w+line.slice(pos+word.length)
 const law=current.ref
 $('tag').textContent=law?(ox?(current.exactAuthority?'주체의 범위가 원문과 같으면 O, 다르면 X':'법령상 옳으면 O, 틀리면 X'):'빈칸에 들어갈 가장 적절한 표현은?'):ox?'원문과 일치하면 O, 다르면 X':'빈칸에 들어갈 말은?'
 let distractor
 $('src').textContent=current.extra?'국가법령정보센터 · 시행규칙 별표 3':name;$('next').textContent='건너뛰기 →'
 function grade(ok,selected){
  if(done)return
  done=true;total++;if(ok)right++
  $('score').textContent='정답 '+right+' / '+total+'회'
  remember([current],ok)
  answerHeading(ok,solution)
  explain(current,ox?(solution==='X'?distractor:''):(!ok&&selected?selected.textContent:''))
  for(const el of $('answer').children){
   el.disabled=true
   if(ox||law){
    if(el.textContent===solution)el.dataset.grade='hit'
    else if(el===selected)el.dataset.grade='miss'
   }
  }
  showVerdict(ok)
 }
 function button(label,fn){
  const el=document.createElement('button');el.textContent=label;el.className=ox?'ox':'green';el.onclick=fn;$('answer').append(el)
 }
 let solution=word
 if(ox){
  const alt=law?random(current.wrong):/^\d/.test(word)?word.replace(/\d$/,n=>(+n+1)%10):random(rows.filter(r=>r.word!==word&&!/^\d/.test(r.word)&&!line.includes(r.word)).map(r=>r.word))||'다른 '+word
  distractor=alt
  solution=Math.random()<.5?'O':'X'
  $('q').textContent=(law?shortLaw(current)+'\n':'')+(solution==='O'?line:alter(alt))
  for(const x of ['O','X'])button(x,e=>grade(x===solution,e.currentTarget))
 }else{
  $('q').textContent=alter('〔 ____ 〕')
  if(law){
   $('answer').className='choices'
   const choices=[word,...current.wrong]
   for(let i=choices.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[choices[i],choices[j]]=[choices[j],choices[i]]}
   for(const choice of choices)button(choice,e=>grade(choice===word,e.currentTarget))
   return
  }
  const input=document.createElement('input');input.placeholder='답 입력';$('answer').append(input)
  const check=()=>grade(input.value.trim().toLowerCase()===word.toLowerCase())
  input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();check()}}
  button('정답 확인',check);input.focus()
 }
}
function examQuestion(rows){
 const compare=turn%3===0&&!$('family').value
 const pool=rows.filter(r=>(compare||r.name===current.name)&&r.ref&&!r.quote&&r.line.length<165&&!/다음 각|제\d+항에 따른|다음과 같다\.$|\(가\)|^【시험위원/.test(r.line))
 const seed=pool.includes(current)?current:null
 if(!seed)return false
 const group=[seed]
 while(group.length<4){
  const candidates=pool.filter(r=>!group.some(g=>r.ref===g.ref||r.line===g.line||r.source===g.source))
  if(!candidates.length)return false
  const similar=candidates.filter(r=>r.kind===seed.kind&&(!compare||r.family!==seed.family))
  group.push(random(similar.length?similar:candidates))
 }
 group.splice(0,4,...mix(group))
 trackShown(group)
 current={...seed,files:group.map(r=>r.name)}
 const correct=Math.floor(Math.random()*4),positive=Math.random()<.5
 const labels='①②③④',notes=[]
 $('tag').textContent='실전 4지선다 · 소방관계법규'
 const families=new Set(group.map(r=>r.family))
 $('q').textContent=(families.size===1?'「'+seed.family+'」 관련 규정':'다음 각 법령')+'에 관한 설명으로 '+(positive?'옳은':'옳지 않은')+' 것은?'
 $('answer').className='choices'
 group.forEach((r,i)=>{
  const valid=(i===correct)===positive
  const value=valid?r.word:random(r.wrong)
  const el=document.createElement('button')
  el.textContent=labels[i]+'  '+(families.size>1?r.family+' ':'')+r.level+'  ·  '+r.line.slice(0,r.pos)+value+r.line.slice(r.pos+r.word.length)
  notes.push({row:r,wrong:valid?'':value})
  el.onclick=()=>{
   if(done)return
   done=true;total++;if(i===correct)right++
   $('score').textContent='정답 '+right+' / '+total+'회'
   remember(group,i===correct)
   answerHeading(i===correct,labels[correct])
   notes.forEach((note,j)=>explain(note.row,note.wrong,labels[j],i===j))
   for(const b of $('answer').children)b.disabled=true
   $('answer').children[correct].dataset.grade='hit';$('answer').children[correct].className='green'
   if(i!==correct)el.className='miss'
   showVerdict(i===correct)
  }
  $('answer').append(el)
 })
 $('src').textContent='보기별 근거는 채점 후 표시됩니다.'
 $('next').textContent='건너뛰기 →'
 return true
}
function resetDeck(){activeRows=null;deck=[];groupCycle=[];formatDeck=[];practiceCycle=[];seriesQuestion.index=0;draw()}
function inScope([name,file]){
 return (!$('family').value||file.info?.key===$('family').value)
  &&(!$('tier').value||file.info?.tier===$('tier').value)
  &&(!$('filter').value||name===$('filter').value)
}
function updateScope(){
 const files=[...cache].filter(([,f])=>f.rows.length||f.rows.passages?.length)
 function fill(id,label,items){
  const select=$(id),prev=select.value
  select.replaceChildren(new Option(label,''))
  for(const [value,title] of items)select.add(new Option(title,value))
  if(items.has(prev))select.value=prev
 }
 const families=new Map(files.map(([,f])=>[f.info.key,f.info.family]))
 fill('family','전체 법령 섞기',families)
 const bar=$('subjects')
 bar.replaceChildren()
 const extra=[...families].filter(([key])=>!subjects.some(s=>s.key===key)).map(([key,family])=>({key,family,label:family}))
 for(const {label,key,family} of [{key:'',family:'전체 과목'},...subjects,...extra]){
  const b=key?piece('button','',({기본법:'소방기본법',공사업법:'소방시설공사업법',시설법:'소방시설법',예방법:'화재예방법',위험물법:'위험물안전관리법'})[label]||label):$('allSubjects')
  const available=!key||families.has(key)
  b.title=family+(available?'':' · 자료 없음')
  b.disabled=!available
  b.setAttribute('aria-pressed',String($('family').value===key))
  if(!available)b.append(piece('small','','자료 없음'))
  b.onclick=()=>{
   $('family').value=key
   $('tier').value=''
   $('family').onchange()
  }
  if(key)bar.append(b)
 }
 const group=files.filter(([,f])=>!$('family').value||f.info.key===$('family').value)
 fill('tier','전체 종류',new Map(group.map(([,f])=>[f.info.tier,f.info.tier])))
 fill('filter','전체 파일',new Map(group.filter(([,f])=>!$('tier').value||f.info.tier===$('tier').value).map(([n])=>[n,n])))
 const tiers=$('tiers')
 tiers.replaceChildren()
 for(const level of ['','법률','시행령','시행규칙']){
  const b=piece('button','',level||'전체')
  b.disabled=!!level&&!group.some(([,f])=>f.info.tier===level)
  b.setAttribute('aria-pressed',String($('tier').value===level))
  b.onclick=()=>{$('tier').value=level;$('tier').onchange()}
  tiers.append(b)
 }
 $('scope').hidden=$('filter').length<=2
 renderProgress()
 const selected=files.filter(inScope)
 $('selection').textContent=[families.get($('family').value)||'전체 과목',$('tier').value||'전체 종류','출제 포인트 '+selected.reduce((n,[,f])=>n+f.rows.length,0).toLocaleString('ko-KR')+'개'].join('  ·  ')
}
for(const id of ['family','tier'])$(id).onchange=()=>{
 $('filter').value=''
 updateScope()
 resetDeck()
 refreshPractice()
}
$('next').onclick=()=>{
 draw()
 $('standard').scrollIntoView({block:'start',behavior:'instant'})
}
$('filter').onchange=()=>{updateScope();resetDeck();refreshPractice()}
Array.from($('modes').children).forEach((el,i)=>el.onclick=()=>{
 $('modes').children[mode].className='';mode=i;el.className='active';if(folder)resetDeck()
})
function displayBank(next,force=true){
  const keep=!force&&current&&(current.files||[current.name]).every(n=>next.has(n)&&next.get(n)===cache.get(n))
  folder??=true
  const order=['법률','시행령','시행규칙','기타']
  for(const [name,file] of next)file.info??=classify(name)
  cache=new Map([...next].sort(([,a],[,b])=>a.info.key.localeCompare(b.info.key,'ko')||order.indexOf(a.info.tier)-order.indexOf(b.info.tier)))
  activeRows=null;deck=[];groupCycle=[];practiceCycle=[];formatDeck=[]
  updateScope()
  $('list').replaceChildren()
  let count=0
  let last='',groups=0
  for(const [name,f] of cache){
   if(last!==f.info.key){
    last=f.info.key;groups++
    const h=document.createElement('h3');h.textContent=f.info.family;$('list').append(h)
   }
   count+=f.rows.length
   const p=document.createElement('p');p.textContent=f.info.tier+' · '+name+' · '+f.msg;$('list').append(p)
  }
  $('summary').textContent='자료 목록 · '+groups+'개 분류 · 출제 포인트 '+count+'개'
  if(!keep)draw()
  refreshPractice(!force)
}
function loadBank(bank){
 const next=new Map()
 for(const file of bank.files){
  file.rows.passages=file.passages
  next.set(file.name,file)
 }
 displayBank(next)
 const used=subjects.filter(s=>bank.files.some(f=>f.info.key===s.key&&f.rows.length)).length
 $('status').textContent=used+' / 6 과목  ·  '+next.size+'개 파일  ·  최종 갱신 '+bank.updated
}
// Each variant carries its own evidence. Skip a rule if its anchor is missing.
function lawQuestions(text,info){
 const rows=[],parts=new Map()
 let article='',title='',para='',lead='',parent
 for(let s of text.split(/\r?\n/)){
  s=s.replace(/<[^>]*>/g,'').replace(/\s+/g,' ').trim()
  if(/^부\s*칙/.test(s))break
  if(!s||/^\[/.test(s))continue
  const head=s.match(/^제(\d+조(?:의\d+)?)\s*\(([^)]+)\)\s*/)
  if(head){
   article=head[1];title=head[2];para='';lead='';s=s.slice(head[0].length)
  }else if(/^제\d+(?:장|절|관|조(?:의\d+)? 삭제)/.test(s)){article='';parent=null;continue}
  if(!article||!s)continue
  // Numbered sub-items belong to the preceding 목, not to the paragraph itself.
  if(/^\d+\)/.test(s))continue
  if(/^[①-⑳]/.test(s)){para='제'+(s.charCodeAt(0)-9311)+'항';s=s.slice(1).trim()}
  const item=s.match(/^(\d+(?:의\d+)?)\.\s*/)
  if(item)s=s.slice(item[0].length)
  if(!s||/^삭제/.test(s))continue
  const sub=s.match(/^([가-하])\.\s*/)
  if(sub){
   if(parent&&parent.ref.startsWith('제'+article+para+'제')){
    const ref=parent.ref.replace('호 (','호'+sub[1]+'목 (')
    parts.set(ref,{ref,s:s.slice(sub[0].length),lead,title,item:true,source:parent.source+'\n'+s})
   }
   continue
  }
  if(!item)lead=s
  const ref='제'+article+para+(item?'제'+item[1]+'호':'')+' ('+title+')'
  parts.set(ref,{ref,s,lead,title,item:!!item,source:item?lead+'\n'+item[0]+s:s})
  parent=item?parts.get(ref):null
 }
 const level=info&&info.tier!=='기타'?info.tier:/이 규칙은/.test(text)?'시행규칙':/이 영은/.test(text)?'시행령':'법률'
 const fire=info?info.key==='소방기본법':/소방기본법/.test(text.slice(0,400))
 function add(p,kind,line,word,alts,tip,pos=line.indexOf(word)){
  const wrong=[...new Set(alts.split('|').filter(w=>w&&w!==word))]
  if(pos<0||!wrong.length)return
  rows.push({ref:p.ref,source:p.source,line,pos,word,wrong,kind,tip})
 }
 const definitions=new Map()
 if(!fire&&level==='법률'){
  for(const p of parts.values()){
   if(!p.ref.startsWith('제2조제')||!p.item)continue
   const m=p.s.match(/^“([^”]+)”(?:이?란|이?라 함은)\s+(.+)$/)
   if(m)definitions.set(m[1],{p,body:m[2]})
  }
  for(const [term,{p,body}] of definitions){
   if(!body.endsWith('다.')||/다음 각/.test(body))continue
   const options=[...definitions.keys()].filter(x=>x!==term).slice(0,3)
   add(p,'법정 정의','“'+term+'”의 법정 정의는 다음과 같다.\n'+body,term,options.join('|'),'정의에 포함되는 대상과 요건을 함께 확인하세요.')
  }
 }
 for(const p of parts.values()){
  const {s,ref,title,item,lead}=p
  // Complete provisions only. Do not turn article references or revision dates into blanks.
  if(!item&&s.endsWith('다.')&&!s.includes('다음 각')&&s.length<=285){
   const line='【'+title+'】 '+s
   for(const w of ['행정안전부령','대통령령','시ㆍ도의 조례']){
    if(level!=='법률'||!s.includes(w)||!s.includes(w+'으로')&&!s.includes(w+'로'))continue
    const suffix=w.endsWith('례')?'로':'으로'
    add(p,'위임 형식',line,w+suffix,'대통령령으로|행정안전부령으로|시ㆍ도의 조례로|소방청 고시로','어떤 사항을 어느 규정에 위임했는지 구분하세요.')
   }
   if(fire){
    const roles=[
     '소방청장, 소방본부장 또는 소방서장은','소방본부장, 소방서장 또는 소방대장은',
     '소방청장 또는 시ㆍ도지사는','소방청장 또는 소방본부장은',
     '소방청장은','시ㆍ도지사는','소방대장은','소방대원은','관계인은',
     '소방청장 및 시ㆍ도지사는','소방청장, 소방본부장 및 소방서장은','소방본부장이나 소방서장은']
    const role=roles.find(r=>s.startsWith(r))
    if(role){
 const options=role.includes(',')?[roles[0],roles[1],'소방청장, 소방본부장 또는 소방대장은'].filter((_,i)=>!(i===0&&role===roles[10])):
      role.includes(' ')?['소방청장 또는 시ㆍ도지사는','소방청장 또는 소방본부장은','소방본부장이나 소방서장은'].filter((_,i)=>!(i===0&&role===roles[9])):
      ['소방청장은','시ㆍ도지사는','소방본부장은','소방서장은']
     add(p,'권한 주체',line,role,options.join('|'),'이 조항의 주체 전체를 확인하세요. '+role.replace(/[은는]$/,'')+'입니다.')
    }
   }
   const modal=[['하여야 한다.','할 수 있다.'],['할 수 있다.','하여야 한다.'],['해야 한다.','할 수 있다.']].find(([w])=>s.endsWith(w))
   if(modal&&!/다만|이 경우|아니할|노력|아니하여야|아니해야|제외한다\.$/.test(s)&&s.indexOf(modal[0])===s.length-modal[0].length){
    add(p,'의무와 재량',line,...modal,modal[0].startsWith('할')?'법에서 선택할 수 있도록 허용한 사항입니다.':'법에서 이행을 요구하는 의무입니다.')
   }
  }
  if(!fire&&!item&&s.endsWith('다.')&&!s.includes('다음 각')&&s.length<=260){
   const line='【'+title+'】 '+s
   const authority=s.match(/^(소방청장|소방본부장|소방서장|행정안전부장관|시ㆍ도지사)(은|는) /)
   if(authority)add(p,'권한 주체',line,authority[0].trim(),'소방청장은|소방본부장은|소방서장은|행정안전부장관은|시ㆍ도지사는','이 항에서 정한 주체를 원문과 비교하세요.')
   for(const match of s.matchAll(/(?<![제\d.,천만])(\d+)(일 이내|일 전까지|일 전|개월 이내|개월마다|년마다|년간|만원 이하|명 이상|명 이하|배 이상|배 미만|회 이상|시간 이내|년 이내|년 이상|개월 이상)/g)){
    const unit=match[2]
    const numbers=unit.startsWith('일')?[7,10,15,30,60,90]:unit.startsWith('만원')?[50,100,200,300,500,1000]:[1,2,3,5,7,10]
    const wrong=numbers.sort((a,b)=>Math.abs(a-match[1])-Math.abs(b-match[1])).map(n=>n+unit).filter(w=>!s.includes(w))
      add(p,'수치와 기한',line,match[0],wrong.slice(0,3).join('|'),'수치와 단위, 적용 조건을 원문에서 확인하세요.',line.length-s.length+match.index)
   }
  }
  if(!fire&&level==='법률'&&item&&/^(벌칙|과태료)$/.test(title)&&!ref.includes('목 (')&&s.length<150&&!/다음 각|내지|^제\d+조.*제\d+조/.test(s)&&/(자|사람)$/.test(s)){
   const penalty=lead.match(/(?:\d+년 이하의 징역 또는 )?[\d천]+만원 이하의 (?:벌금|과태료)/)?.[0]
   if(penalty&&s.replace(/^제\d+조(?:의\d+)?(?:제\d+항)?(?:제\d+호)?/,'').length>16){
    const alts=['1년 이하의 징역 또는 1천만원 이하의 벌금','3년 이하의 징역 또는 3천만원 이하의 벌금','300만원 이하의 벌금','300만원 이하의 과태료','200만원 이하의 과태료','500만원 이하의 과태료','1천만원 이하의 벌금','1천500만원 이하의 벌금']
    const actor=s
    if(actor.length>=14&&!/^제\d+조.*명령/.test(actor)){
     const line='“'+actor+'”에 대한 법정 제재는 '+penalty+'이다.'
     const wrong=alts.filter(a=>a!==penalty).sort((a,b)=>Number(b.endsWith(penalty.slice(-2)))-Number(a.endsWith(penalty.slice(-2))))
     add(p,'위반행위별 벌칙 및 과태료',line,penalty,wrong.slice(0,4).join('|'),'해당 행위에 적용되는 제재의 종류와 법정 상한을 모두 비교하세요.')
     rows.at(-1).focus=true
    }
   }
  }
  if(!fire||level!=='법률')continue
  if(/^제16조의[23]제1항제[1-4]호/.test(ref)){
   const action=s.replace(/ 등 지원활동$| 지원활동$/,'').replace(/ 등$/, '')
   add(p,'활동 구분','「'+action+'」의 법정 분류는 '+title+'이다.',title,'소방지원활동|생활안전활동|소방교육ㆍ훈련','행사 대기와 제설은 소방지원활동, 고드름 제거와 벌 퇴치는 생활안전활동입니다.')
  }
  if(/^제2조제[1-6]호/.test(ref)){
   const m=s.match(/^“([^”]+)”(?:\([^)]+\))?(?:이란|란) (.+)을 말한다\.$/)
   if(m&&!s.includes('다음 각'))add(p,'법정 정의','“'+m[1]+'”의 정의는 다음과 같다. '+m[2]+'.',m[1],'소방대상물|관계지역|관계인|소방대장','정의 조항에서 범위와 구성 요건을 확인하세요.')
  }
  if(item&&/^(제5[0246]조)/.test(ref)&&/이하의 (벌금|과태료)/.test(lead)&&!s.includes('다음 각')&&!ref.includes('목 (')){
   const penalty=lead.match(/(?:\d+년 이하의 징역 또는 )?\d+천?만원 이하의 (?:벌금|과태료)/)?.[0]
   if(penalty){
    const alts=penalty.includes('징역')?'3년 이하의 징역 또는 3천만원 이하의 벌금|300만원 이하의 벌금':
     penalty.includes('과태료')?'500만원 이하의 과태료|200만원 이하의 과태료|100만원 이하의 과태료|100만원 이하의 벌금':'300만원 이하의 벌금|100만원 이하의 벌금|100만원 이하의 과태료'
    add(p,'위반행위와 제재','다음 위반에 대한 법정 제재는 '+penalty+'이다.\n“'+s+'”',penalty,alts,'위반행위에 대응하는 제재의 종류와 상한을 함께 기억하세요.')
   }
  }
  for(const [word,alts,kind] of [
   ['5년마다','매년|3년마다|10년마다','계획 주기'],['11월 9일','11월 1일|9월 11일|11월 19일','기념일'],
   ['2년간','1년간|3년간|5년간','응시 제한'],['9명 이내','7명 이내|10명 이내|11명 이내','임원 정수'],
   ['사단법인','재단법인','준용 규정'],['재단법인','사단법인','준용 규정'],
   ['3년, 손실이 발생한 날부터 5년간','5년, 손실이 발생한 날부터 3년간|3년, 손실이 발생한 날부터 10년간','소멸시효'],
   ['100만원 이하의 과태료','200만원 이하의 과태료|100만원 이하의 벌금','제재 상한'],
   ['20만원 이하의 과태료','50만원 이하의 과태료|100만원 이하의 과태료','제재 상한'],
   ['3년 이하의 징역 또는 3천만원 이하의 벌금','5년 이하의 징역 또는 5천만원 이하의 벌금|300만원 이하의 벌금','법정형']
  ]){
   if(!item&&s.includes(word)&&!s.includes('다음 각'))add(p,kind,'【'+title+'】 '+s,word,alts,kind==='준용 규정'?'한국119청소년단은 사단법인, 한국소방안전원은 재단법인 규정을 준용합니다.':'해당 조문의 기준과 단위를 함께 확인하세요.')
  }
 }
 if(fire)fireCases(parts,add,level)
 if(fire&&level==='시행규칙'&&text.includes('별표 3과 같다')&&text.includes('제641호')){
  for(const [item,topic,word,alts] of [
   ['1가','주거·상업·공업지역에서 소방대상물까지의 수평거리','100m 이하','140m 이하|120m 이하|80m 이하'],
   ['1나','주거·상업·공업지역 이외의 지역에서 소방대상물까지의 수평거리','140m 이하','100m 이하|120m 이하|150m 이하'],
   ['2가','소화전의 소방용호스 연결금속구 구경','65mm','50mm|75mm|100mm'],
   ['2나','급수탑의 급수배관 구경','100mm 이상','65mm 이상|100mm 이하|150mm 이상'],
   ['2나','급수탑 개폐밸브의 지상 높이','1.5m 이상 1.7m 이하','1.2m 이상 1.5m 이하|1.5m 이상 1.8m 이하|1.7m 이상 2m 이하'],
   ['2다(1)','저수조의 지면 기준 낙차','4.5m 이하','4.5m 이상|5m 이하|3m 이하'],
   ['2다(2)','저수조 흡수부분의 수심','0.5m 이상','0.5m 이하|1m 이상|0.3m 이상'],
   ['2다(5)','저수조 원형 흡수관 투입구의 지름','60cm 이상','50cm 이상|60cm 이하|65cm 이상']
  ]){
   const line='소방용수시설 설치기준 중 ‘'+topic+'’의 기준값은 '+word+'이다.'
   add({ref:'제6조제2항 별표 3 '+item,source:'국가법령정보센터 별표 3 요약 · '+topic+' — '+word},'설치 기준',line,word,alts,'단위와 이상·이하의 방향을 확인하세요.')
   rows.at(-1).extra=true
  }
 }
 if(typeof addReviewRows==='function')addReviewRows(info,parts,rows)
 refineRows(rows,level)
 rows.passages=[...parts.values()].filter(p=>!p.item&&!p.s.includes('다음 각')&&p.s.endsWith('다.'))
  .map(p=>({line:p.s,ref:level+' '+p.ref}))
 return rows
}

function fireCases(parts,add,level){
 // id, required evidence, stem with one slot, correct completion, alternatives, rationale
 const bank={
 '법률':[
 ['5제1항','소방청장은 소방박물관을, 시ㆍ도지사는 소방체험관','소방박물관과 소방체험관의 설립·운영 주체는 순서대로 @이다.','소방청장과 시ㆍ도지사','시ㆍ도지사와 소방청장|소방청장과 소방본부장|소방본부장과 소방서장','박물관은 중앙, 체험관은 시ㆍ도에 대응합니다.'],
 ['10제1항','관할 소방서장과 사전협의','수도법에 따라 소화전을 설치하는 일반수도사업자는 @과 사전협의를 거치고 설치 사실도 같은 기관장에게 통지해야 한다.','관할 소방서장','관할 소방본부장|소방청장','설치 전 협의와 설치 후 통지의 상대방은 같습니다.'],
 ['6제4항','매년 수립하여 소방청장에게','시ㆍ도지사는 종합계획의 시행에 필요한 세부계획을 @ 수립해 소방청장에게 제출해야 한다.','매년','2년마다|3년마다|5년마다','종합계획의 주기와 세부계획의 주기를 구분하세요.'],
 ['9제1항','경비의 일부','국가는 소방장비 구입 등 시ㆍ도 소방업무에 필요한 경비의 @를 보조한다.','일부','전부','국고보조의 범위를 묻는 문제입니다.'],
 ['16의4제1항','보험 또는 공제에 가입하여야','소방업무 수행 중 고의 또는 과실로 법령을 위반해 타인에게 입힌 손해의 배상을 보장하기 위한 보험 또는 공제 가입은 @이다.','법정 의무','재량 사항','가입 주체는 소방청장 또는 시ㆍ도지사입니다.'],
 ['23제1항','소방대장은','위급한 상황이 발생한 현장에서 소방활동구역을 설정하고 출입을 제한할 수 있는 주체로 법이 명시한 직책은 @이다.','소방대장','소방청장|시ㆍ도지사|소방본부장','피난 명령의 주체와 구별하세요.'],
 ['44의2제2항','소방청장이 임명','한국소방안전원의 원장과 감사는 @이 임명한다.','소방청장','행정안전부장관|소방본부장|국무총리','원장과 감사의 임명권자는 같습니다.'],
 ['49의2제2항','안 날부터 3년, 손실이 발생한 날부터 5년','손실보상청구권의 소멸시효는 손실을 안 날부터 (가), 손실이 발생한 날부터 (나)이다.\n(가)와 (나)는 각각 @이다.','3년과 5년','5년과 3년|2년과 5년|3년과 10년','기산점이 다릅니다. 인지 시점은 3년, 발생 시점은 5년입니다.']
 ],
 '시행령':[
 ['1의4제3항','3월 31일까지','세부계획 추진실적 제출과 평가결과 통보의 기한은 순서대로 @이다.','1월 31일과 3월 31일','1월 31일과 2월 말일|2월 말일과 3월 31일|3월 31일과 5월 31일','실적은 시ㆍ도지사가 제출하고 결과는 소방청장이 통보합니다.'],
 ['2의2제2호','시ㆍ도지사가','화재경계지구 외에도 @ 비상소화장치 설치가 필요하다고 인정한 지역은 설치대상에 해당한다.','시ㆍ도지사가','소방서장이|소방본부장이|시장ㆍ군수ㆍ구청장이','필요성 인정 권한은 시ㆍ도지사에게 있습니다.'],
 ['7의10제2호','한국소방산업기술원','시행령 제7조의10제2호에서 소방안전교육사의 배치대상으로 명시한 기관은 @이다.','한국소방산업기술원','한국소방시설협회|한국119청소년단|한국소방안전원','한국소방안전원은 제1호, 한국소방산업기술원은 제2호에 규정되어 있습니다.'],
 ['7의15제6호','구조차','운행기록장치 장착 대상 중 시행령 제7조의15제6호에 직접 명시된 차량은 @이다.','구조차','구급차|지휘차|화재조사차','기타 소방청장이 정하는 자동차에 관한 제7호와 구분하세요.'],
 ['11제1항제2호','교환가액','물건을 수리할 수 없는 경우 그 물건 자체에 대한 손실보상 기준은 @이다.','손실을 입은 당시의 해당 물건의 교환가액','취득 당시 구입가격|청구 당시 교환가액|지급 당시 교환가액','수리 가능 여부와 가격의 기준 시점이 핵심입니다.'],
 ['14제3항','미리 지명한 위원','손실보상심의위원장이 부득이한 사유로 직무를 수행하지 못하면 @이 직무를 대행한다.','위원장이 미리 지명한 위원','위원 중 최연장자인 위원|위원들이 호선한 위원','직무대행자는 위원장이 사전에 지정합니다.'],
 ['15제2항','출석위원 과반수','손실보상심의위원회는 재적위원 과반수 출석으로 개의하고 @의 찬성으로 의결한다.','출석위원 과반수','재적위원 과반수|출석위원 3분의 2 이상|재적위원 3분의 2 이상','개의는 재적위원, 의결은 출석위원이 기준입니다.'],
 ['1의2제2항','18명 이내','소방기술민원센터는 센터장을 포함하여 @로 구성한다.','18명 이내','15명 이내|20명 이내|25명 이내','센터장을 포함한 상한입니다.'],
 ['7의3제2항','선택형을, 제2차 시험은 논술형','소방안전교육사 제1차 및 제2차 시험의 원칙적인 방식은 순서대로 @이다.','선택형과 논술형','논술형과 선택형|선택형과 실기형|서술형과 논술형','2차에는 주관식 단답형 또는 기입형도 포함할 수 있습니다.'],
 ['7의3제3항','다음 회의 시험에 한정','소방안전교육사 제1차 합격자는 @ 제1차 시험을 면제받는다.','다음 회의 시험에 한정하여','다음 두 회에 걸쳐|이후 모든 회차에서','연수가 아닌 시험 회차를 기준으로 합니다.'],
 ['7의8제1항','40점 이상, 전과목 평균 60점 이상','소방안전교육사 제1차 시험의 합격 기준은 매과목 @이다.','40점 이상, 전과목 평균 60점 이상','40점 이상, 전과목 평균 70점 이상|50점 이상, 전과목 평균 60점 이상|60점 이상, 전과목 평균 70점 이상','과락 기준과 평균 기준을 모두 충족해야 합니다.'],
 ['7의12제1호','100세대 이상','예외에 해당하지 않는 아파트의 소방자동차 전용구역 설치 기준은 @이다.','100세대 이상','100세대 초과|150세대 이상|50세대 이상','정확히 100세대인 경우도 포함됩니다.'],
 ['7의12제2호','3층 이상','예외에 해당하지 않는 기숙사의 소방자동차 전용구역 설치 기준은 @이다.','3층 이상','3층 초과|5층 이상|6층 이상','아파트는 세대수, 기숙사는 층수로 판단합니다.'],
 ['7의13제1항','각 동별 전면 또는 후면','소방자동차 전용구역은 원칙적으로 @ 1개소 이상 설치해야 한다.','각 동별 전면 또는 후면에','단지 전체에|각 동별 전면에만|각 동별 후면에만','여러 동에 접근할 수 있는 경우에도 소방청장이 정하는 예외 요건을 확인하세요.'],
 ['8제6호','소방대장이','소방활동구역에 출입할 수 있는 사람 중 그 밖에 소방활동을 위해 출입 허가를 받은 사람의 허가권자는 @이다.','소방대장','소방청장|시ㆍ도지사|경찰서장','구역의 설정 주체와 연결해 기억하세요.'],
 ['12제4항','10일 이내','손실보상 결정 내용은 결정일부터 (가) 이내에 통지하고, 특별한 사유가 없다면 지급 결정한 보상금은 통지일부터 (나) 이내에 지급한다.\n(가)와 (나)는 각각 @이다.','10일과 30일','30일과 10일|10일과 60일|20일과 30일','결정일과 통지일을 기준으로 각각 기한을 셉니다.'],
 ['13제2항','5명 이상 7명 이하','손실보상심의위원회의 일반적인 위원 수는 위원장 1명을 포함해 @이다.','5명 이상 7명 이하','3명 이상 5명 이하|5명 이상 9명 이하|7명 이상 9명 이하','청구금액 100만원 이하 사건에는 별도 예외가 있습니다.']
 ],
 '시행규칙':[
 ['3제2항제1호가목','사망자가 5인 이상','종합상황실의 지체 없는 화재 보고 기준 중 사망자와 사상자 수의 하한은 각각 @이다.','5인과 10인','3인과 10인|5인과 15인|3인과 5인','사망자 또는 사상자 중 한 기준만 충족해도 보고 대상입니다.'],
 ['3제2항제1호나목','100인 이상','종합상황실의 지체 없는 보고 대상인 화재의 이재민 수 기준은 @이다.','100인 이상','50인 이상|100인 초과|200인 이상','규칙상 보고 시점은 지체 없이입니다.'],
 ['3제2항제1호다목','50억원 이상','종합상황실의 화재 보고 사유 중 재산피해액 기준은 @이다.','50억원 이상','30억원 이상|100억원 이상|50억원 초과','경계값인 50억원도 포함됩니다.'],
 ['8의2제1항','종합상황실장에게 직접','소방력 동원을 요청할 때 긴급한 경우 소방청장은 시ㆍ도 소방본부 또는 소방서의 @에게 직접 요청할 수 있다.','종합상황실장','예방담당자|현장지휘대장','통상적인 요청 상대는 시ㆍ도지사입니다.'],
 ['3제1항','최고직위에 있는 자','종합상황실 근무자 중 최고직위자가 2명 이상이면 @가 실장이 된다.','선임자','최연장자|최연소자','직위가 같을 때는 선임 여부가 기준입니다.'],
 ['3제1항제3호','하급소방기관에 대한 출동지령','종합상황실의 실장의 업무에는 하급소방기관에 대한 (가) 또는 동급 이상의 소방기관 및 유관기관에 대한 (나)가 포함된다.\n(가)와 (나)는 각각 @이다.','출동지령과 지원요청','지원요청과 출동지령|출동지령과 출동지령|지원요청과 지원요청','기관 간 관계에 따라 지령과 요청을 구별합니다.'],
 ['6제3항제2호','형식승인','비상소화장치의 소방호스 및 관창은 @ 및 제품검사 기술기준에 적합해야 한다.','형식승인','성능인증','장치함에 적용되는 성능인증과 구분하세요.'],
 ['6제3항제3호','성능인증','비상소화장치함은 @ 및 제품검사 기술기준에 적합해야 한다.','성능인증','형식승인','소방호스 및 관창에는 형식승인 기준이 적용됩니다.'],
 ['13','소방청장, 소방본부장 및 소방서장','소방자동차 운행기록장치 데이터의 저장·관리 의무자는 @이다.','소방청장, 소방본부장 및 소방서장','소방청장 및 소방본부장만|소방본부장 및 소방서장만|소방청장만','저장·관리에는 소방서장도 포함됩니다.'],
 ['13의3제1항','소방청장 및 소방본부장','과속·급감속·급출발 등 운행기록의 점검·분석 의무자로 명시된 사람은 @이다.','소방청장 및 소방본부장','소방청장, 소방본부장 및 소방서장|소방본부장 및 소방서장|소방서장','저장·관리 의무자 중 소방서장은 점검·분석 의무자에 포함되지 않습니다.']
 ]}
 for(const [id,anchor,stem,word,alts,tip] of bank[level]){
  const ref='제'+id.replace(/^\d+/,n=>n+'조')+' '
  const p=[...parts.values()].find(p=>p.ref.startsWith(ref)&&p.s.includes(anchor))
  if(p)add(p,'핵심 비교',stem.replace('@',word),word,alts,tip)
 }
 if(level==='법률')return
 for(const p of parts.values()){
  const {s,title,ref}=p
  if(level==='시행규칙'&&ref.startsWith('제8조의5제'))add(p,'활동 구분','「'+s+'」의 법정 분류는 소방지원활동이다.','소방지원활동','생활안전활동|소방교육ㆍ훈련','법 제16조의2에서 위임한 추가 활동입니다.')
  if(level==='시행규칙'&&ref.startsWith('제10조제1항제')){
   const [word,when]=s.split(/\s*:\s*/)
   if(when)add(p,'신호 구분',when+'하는 신호는 '+word+'이다.',word,'경계신호|발화신호|해제신호|훈련신호','신호의 명칭과 발령 상황을 연결하세요.')
  }
  const groups=[
   '10월 31일|11월 30일|12월 31일|9월 30일','1월 31일|2월 말일|3월 31일|4월 30일',
   '24시간|12시간|8시간|16시간','연 1회 이상|월 1회 이상|분기 1회 이상|반기 1회 이상',
   '2년간|3년간|5년간|1년간','연 2회|월 2회|분기 1회|연 1회',
   '6개월 동안|3개월 동안|1년 동안|2년 동안','1일 전까지|3일 전까지|5일 전까지|7일 전까지',
   '2년마다 1회|매년 1회|3년마다 1회|매년 2회','90일 전까지|60일 전까지|30일 전까지|45일 전까지',
   '60일 이내|30일 이내|10일 이내|15일 이내','1개월 이내|2개월 이내|3개월 이내|6개월 이내',
   '9명 이하|7명 이하|11명 이하|15명 이하','3과목|2과목|4과목|1과목','3만원|2만5천원|2만원|5만원',
   '3명|5명|7명|9명','2년으로|3년으로|4년으로|1년으로'
  ]
  for(const group of groups){
   const words=group.split('|')
   const w=words.find(w=>s.includes(w)&&!/[0-9]/.test(s[s.indexOf(w)-1]||''))
   if(group.startsWith('3명')&&!p.item)continue
   if(!w||s.length>230||s.includes('다음 각 목')||s.includes('시험시행일')||ref.startsWith('제13조제2항')||s.includes('연 1회 이상')&&w==='연 1회')continue
   if(p.item&&!title.includes('시험'))continue
   const alts=words.filter(x=>!s.includes(x))
   if(alts.length)add(p,'수치와 기한','【'+title+'】 '+s,w,alts.join('|'),'기준 시점, 단위와 포함 범위를 함께 확인하세요.')
  }
 }
}


// The recall deck uses original text, independently of the exam's distractors.
const memory={deck:[],card:null,hits:0,attempts:0,locked:false}
function mix(list){
 const copy=[...list]
 for(let i=copy.length-1;i>0;i--){
  const j=Math.floor(Math.random()*(i+1))
  ;[copy[i],copy[j]]=[copy[j],copy[i]]
 }
 return copy
}
function targets(line,legal){
 const words=new Set()
 const key=/\d+월\s*\d+일|(?:월 |연 )?\d+(?:천|만)?(?:만원|억원|개월|시간|세대|년|일|회|명|인|층|점|과목|원)(?:마다|간| 이상| 이하| 이내)?|시ㆍ도의 조례|행정안전부장관|행정안전부령|대통령령|시ㆍ도지사|소방청장|소방본부장|소방서장|소방대장|소방대원|소방공무원|관계인|관계 행정기관|일반수도사업자|소방관서의 장|소방안전교육사시험|소방안전교육사|소방안전교육훈련|소방교육ㆍ훈련|소방력|소방업무|소방지원활동|생활안전활동|소방활동구역|소방활동|소방대상물|소방자동차|자체소방대|소방용수시설|비상소화장치|소방박물관|소방체험관|소방정보통신망|(?:119)?종합상황실|종합계획|세부계획|운행기록장치|손실보상심의위원회|보상위원회|소방기술민원센터|한국소방안전원|한국119청소년단|소방산업|소방장비|재단법인|사단법인|안전원장|소방신호|소방기술|정당한 사유|지체 없이|매년|수립ㆍ시행|설치ㆍ운영|점검ㆍ분석|저장ㆍ관리|유지ㆍ관리|과태료|벌금|징역|보험 또는 공제|소방안전교육|할 수 있다|하여야 한다|해야 한다/g
 for(const m of line.matchAll(key))words.add(m[0])
 if(legal){
  const terms=/화재조사전담부서|화재조사관|화재감정기관|화재현장|통제구역|소방관서장|시공능력평가|소방시설업자|소방시설업|소방공사감리업자|소방시설공사업자|소방기술자|감리원|하수급인|발주자|완공검사|착공신고|특정소방대상물|소방시설관리사|소방시설관리업자|소방시설등|소방용품|화재안전기준|성능위주설계|자체점검|작동점검|종합점검|소방안전관리보조자|소방안전관리대상물|소방안전관리자|화재안전조사|화재예방강화지구|화재예방안전진단|기본계획|지정수량|제조소등|제조소|취급소|이동탱크저장소|저장소|위험물안전관리자|위험물운송자|위험물운반자|예방규정|정기점검|정기검사|과징금|영업정지|등록취소|\d+배(?: 이상| 미만)?/g
  for(const m of line.matchAll(terms))words.add(m[0])
 }
 if(!legal){
  for(const m of line.matchAll(/[가-힣]{2,}|[A-Za-z]{3,}|\d+(?:\.\d+)?/g)){
   const w=m[0].replace(/(이다|에서|으로|은|는|을|를|이|가|의|에)$/,'')
   if(w.length>=2&&!/(하다|한다|다|하는|있는|위한|대한|따른|그런|그리고)$/.test(w)&&![...words].some(x=>x.includes(w)||w.includes(x)))words.add(w)
  }
 }
 if(legal){
  for(const m of line.matchAll(/단독경보형 감지기|소방훈련|안전관리대행기관|안전관리자|소방안전관리업무|소방시설관리업|기술인력|외부전문가|감리업자|소방공사감리업자|화재합동조사단|합동조사단|화재조사|보수교육|화재발생종합보고서|소방시설공사|건축허가등|화재안전조사위원회|화재안전영향평가심의회|시행계획|주택용소방시설|차량용 소화기|발주자|하도급대금|배치기준|재발급|성능인증|형식승인|소방시설관리사|시공능력평가|점검능력 평가|위험물안전관리자|지위승계|안전관리업무|옥내저장소|옥외저장소|옥외탱크저장소|주유취급소|일반취급소|[0-9]+(?:주|명|회|시간|개월|일|년|배|세대)(?: 전까지| 이내| 이하| 이상|마다|간)|\d+천\d*만원/g))words.add(m[0])
 }
 return [...words].filter(w=>![...words].some(other=>other!==w&&other.includes(w))&&
  (!legal||!(/^\d/.test(w)&&line.split(w).slice(0,-1).some(before=>/[\d.,천만]$/.test(before)))))
}
function practiceCards(rows){
 const seen=new Set(),cards=[]
 const primary=new Set(rows.filter(r=>r.focus).map(r=>r.ref))
 for(const p of rows.passages||rows){
  const line=p.line
  if(!line||line.length>340||seen.has(line))continue
  seen.add(line)
  const words=targets(line,!!p.ref)
  if(words.length>=2)cards.push({line,ref:p.ref,words,focus:primary.has(p.ref)})
 }
 return cards
}
function refreshPractice(keep=false){
 const old=memory.card
 memory.deck=[]
 for(const [name,file] of cache){
  if(!inScope([name,file]))continue
  file.cards??=practiceCards(file.rows).map(card=>({...card,name}))
  memory.deck.push(...file.cards)
 }
 memory.deck=weightedDeck(memory.deck)
 if(keep&&memory.deck.includes(old)){
  memory.deck.splice(memory.deck.indexOf(old),1)
  return
 }
 if(memory.deck.length>1&&memory.deck.at(-1)===old)memory.deck.unshift(memory.deck.pop())
 memory.card=memory.deck.pop()
 showBlank()
}
// Only store the order of blank indices, never the sentence or its answers.
function rotationKey(card){
 let hash=2166136261
 for(const char of card.line)hash=Math.imul(hash^char.charCodeAt(0),16777619)
 return 'recall:v1:'+hash+':'+card.words.length
}
function rotation(card){
 if(card.order)return card.order
 try{
  const saved=JSON.parse(localStorage.getItem(rotationKey(card)))
  if(Array.isArray(saved)&&saved.length&&saved.every(i=>Number.isInteger(i)&&card.words[i]))return card.order=saved
 }catch{}
 return card.order=mix([...card.words.keys()])
}
function recordBlank(card){
 const last=card.order.pop()
 if(!card.order.length){
  card.order=mix([...card.words.keys()])
  if(card.order.at(-1)===last)card.order.unshift(card.order.pop())
 }
 try{localStorage.setItem(rotationKey(card),JSON.stringify(card.order))}catch{}
}
function showBlank(){
 const card=memory.card
 memory.locked=false
 $('feedback').textContent=''
 $('response').value=''
 $('response').disabled=false
 $('submitAnswer').disabled=true
 $('memoryScore').textContent='정답 '+memory.hits+' / '+memory.attempts+'회'
 for(const id of ['entry','aids','actions'])$(id).hidden=!card
 if(!card){
  $('stage').textContent='자료 확인'
  $('sentence').textContent='빈칸을 바꿀 수 있는 문장이 없습니다.'
  $('origin').textContent='핵심 표현이 두 개 이상인 문장만 사용합니다. 다른 자료를 선택해 보세요.'
  return
 }
 card.word=card.words[rotation(card).at(-1)]
 $('stage').textContent='빈칸 셔플 · '+(memory.deck.length+1)+'문장 남음'
 $('origin').textContent=card.name+(card.ref?' · '+card.ref.split(' (')[0]:'')
 const box=$('sentence')
 box.replaceChildren()
 card.line.split(card.word).forEach((part,i)=>{
  if(i){const mark=document.createElement('mark');mark.textContent='____';box.append(mark)}
  box.append(part)
 })
 $('advance').textContent='건너뛰기 →'
 $('advance').disabled=!memory.deck.length&&[...cache].filter(inScope).reduce((n,[,f])=>n+(f.cards?.length||0),0)<2
}
function markBlank(reveal){
 if(memory.locked||!memory.card)return
 const {word,ref}=memory.card
 const clean=s=>s.normalize('NFC').replace(/[\sㆍ·,]/g,'').toLowerCase()
 if(!reveal&&!clean($('response').value))return
 memory.locked=true
 const ok=clean(word)===clean($('response').value)
 if(!reveal){
  memory.attempts++;if(ok)memory.hits++
  const matches=cache.get(memory.card.name).rows.filter(r=>r.id&&r.ref===ref&&clean(r.word)===clean(word))
  if(matches.length===1)remember(matches,ok)
 }
 $('memoryScore').textContent='정답 '+memory.hits+' / '+memory.attempts+'회'
 for(const el of $('sentence').querySelectorAll('mark')){
  el.textContent=word
  el.className='keyTerm'
 }
 $('feedback').replaceChildren(piece('b',reveal?'':ok?'yes':'no',reveal?'정답 확인 · 점수 제외':ok?'✓ 정답입니다!':'✕ 오답입니다'),'  ',piece('strong','keyTerm',word))
 if(ref)$('feedback').append(piece('div','citation',ref))
 $('response').disabled=true
 $('submitAnswer').disabled=true
 $('aids').hidden=true
 recordBlank(memory.card)
 $('advance').disabled=false
 $('advance').textContent='다음 문제 →'
 $('advance').focus({preventScroll:true})
}
function changeTrack(recall){
 clearVerdict()
 $('training').hidden=$('standard').hidden=$('modes').hidden=recall
 $('practice').hidden=$('guide').hidden=!recall
 $('exam').setAttribute('aria-pressed',String(!recall))
 $('recall').setAttribute('aria-pressed',String(recall))
 if(recall&&!memory.card)refreshPractice()
}
$('exam').onclick=()=>changeTrack(false)
$('recall').onclick=()=>changeTrack(true)
$('advance').onclick=advancePractice
function advancePractice(){
 if(!memory.deck.length)refreshPractice()
 else{
  memory.card=memory.deck.pop()
  showBlank()
 }
 if(memory.card&&!$('practice').hidden){
  $('response').focus({preventScroll:true})
  const rect=$('sentence').getBoundingClientRect()
  if(rect.top<0||rect.bottom>innerHeight)$('practice').scrollIntoView({block:'start'})
 }
}
$('hint').onclick=()=>{
 const word=memory.card.word
 $('feedback').textContent='힌트  '+word.replace(/[가-힣]/g,c=>'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ'[Math.floor((c.charCodeAt(0)-44032)/588)]).replace(/[a-zA-Z0-9]/g,'○')
}
$('reveal').onclick=()=>markBlank(true)
$('response').oninput=()=>{$('submitAnswer').disabled=!$('response').value.trim()}
$('entry').onsubmit=e=>{e.preventDefault();markBlank(false)}



