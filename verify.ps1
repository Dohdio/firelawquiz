$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
$test=(Get-Content index.html -Raw -Encoding utf8).Replace('<script src="bank.js">','<script>Object.defineProperty(window,"localStorage",{value:{data:{},getItem(k){return this.data[k]||null},setItem(k,v){this.data[k]=v}}})</script><script src="bank.js">')
$test+=@"
<script>
try{
 const assert=(v,m)=>{if(!v)throw Error(m)}
 const stats={},counts={},cases=new Set()
 let checked=0,questionsSeen=0,pairs=0,schedules=0
 const buttons=Array.from(document.querySelectorAll('#subjects button'))
 assert(buttons.length===6&&cache.size===18,'subjects')
 for(const [i,subject] of subjects.entries()){
  document.getElementById('subjects').children[i].click()
  assert(document.getElementById('family').value===subject.key,'subject '+i)
  const info=stats[subject.label]=[]
  for(const [j,tier] of ['','법률','시행령','시행규칙'].entries()){
   if(!j)continue
   document.getElementById('tiers').children[j].click()
   const files=[...cache].filter(inScope)
   assert(files.length===1,'scope '+subject.label+tier)
   const [name,f]=files[0]
   assert(f.info.tier===tier&&f.info.key===subject.key,'tier '+name)
   info.push(f.rows.length)
   const rows=f.rows.map(r=>({...r,name,family:f.info.family}))
   for(const r of rows){
    assert(r.ref&&r.source&&r.line.slice(r.pos,r.pos+r.word.length)===r.word,'position '+r.ref)
    assert(r.wrong.length&&!r.wrong.includes(r.word)&&new Set(r.wrong).size===r.wrong.length,'distractor '+r.ref)
    if(r.blank)assert(r.wrong.length>=3&&!replaceAt(r,'').includes(r.word),'blank '+r.ref)
    const shown=scopedPoint(r,name,f.info.family)
    assert(replaceAt(shown,shown.word)===shown.line,'display '+r.ref)
    if(r.word==='생활안전활동'&&r.ref.startsWith('법률 제16조의3제1항제'))assert(shown.line.includes('위급한 상황은 제외'),'condition')
    if(r.quote&&/^소방관서장(은|에게)$/.test(r.word))assert(shown.exactAuthority,'authority scope')
    if(r.schedule){
     const {index,labels,values}=r.schedule
     const table=scheduleTable(r.schedule)
     assert(labels.length===3&&table.querySelector('th.asked').textContent.startsWith(labels[index]),'column '+r.id)
     assert(values[index]===r.word&&table.querySelector('td.asked').textContent===r.word,'sanction '+r.id)
     assert(r.line.includes(labels[index])&&table.querySelectorAll('td').length===3,'stage '+r.id)
     schedules++
    }
    if(r.id==='9dbb655b1f7ceac09f9bcf60')assert(r.line.includes('주차하거나')&&r.line.includes('진입을 가로막는'),'parking')
    if(r.id==='685b146b8813605e068424eb')assert(!r.line.includes('지하층')&&r.tip.includes('지하층'),'height')
    if(r.id==='287c2018023ab0725770019f')assert(r.source.startsWith('4)')&&!r.source.includes('5)'),'dormitory')
    if(r.id==='c5db29e010a6ebc21b67a51c')assert(r.source.startsWith('바.')&&!r.source.includes('3m'),'voltage')
    checked++
   }
   for(const group of groupsFor(rows)){
    if(scenarios[group[0].kind]){
     assert(casePrompt(group),'case: '+group[0].kind)
     cases.add(group[0].kind)
    }
   }
   for(const m of [1,2,3,0]){
    document.getElementById('modes').children[m].click()
    for(let z=0;z<18;z++){
     const answer=document.getElementById('answer'),opts=[...answer.children]
     const tag=document.getElementById('tag').textContent
     counts[tag]=(counts[tag]||0)+1
     assert(current.name===name&&(!current.files||current.files.every(n=>n===name)),'source')
     assert(m===0?true:opts.length===(m===1?2:4),'options '+m+name)
     assert(new Set(opts.map(b=>b.textContent.replace(/^[①②③④]/,''))).size===opts.length,'repeated option')
     const chosen=z%opts.length
     opts[chosen].click()
     assert(done&&document.querySelector('#result .keyTerm')&&document.querySelector('#result .citation'),'explanation')
     assert(opts.filter(b=>b.dataset.grade==='hit').length===1,'answer '+tag)
     const old=total;opts[chosen].click();assert(total===old,'duplicate score')
     questionsSeen++
     draw()
    }
   }
   document.getElementById('recall').click()
   assert(memory.card.name===name,'practice')
   for(const card of f.cards){
    const seen=new Set()
    for(let k=0;k<card.words.length;k++){
     card.word=card.words[rotation(card).at(-1)]
     assert(!seen.has(card.word)&&card.line.includes(card.word),'repeat '+card.word)
     seen.add(card.word);pairs++
     recordBlank(card)
    }
   }
   document.getElementById('exam').click()
  }
 }
 document.getElementById('allSubjects').click()
 assert([...cache].filter(inScope).length===18,'all')
 assert(cases.size===Object.keys(scenarios).length,'cases')
 assert(schedules===11,'sanction tables')
 const L=id=>document.getElementById(id)
 const select=(id,value)=>{L(id).value=value;L(id).onchange()}
 records={};saveProgress()
 L('modes').children[1].click()
 for(const grade of 'SABC'){
  select('gradeFilter',grade)
  assert(current.rank===grade&&activeRows.every(r=>r.rank===grade),'grade '+grade)
 }
 select('gradeFilter','')
 const initial=current
 const key=initial.id
 const wrong=[...L('answer').children].find(b=>b.textContent!==(L('q').textContent.endsWith(initial.line)?'O':'X'))
 assert(wrong,'ox')
 wrong.click()
 assert(current===initial&&done,'manual advance')
 renderNotebook()
 assert(L('mistakes').querySelector('details .keyTerm'),'notebook')
 assert(JSON.parse(localStorage.getItem(progressKey))[key].misses===1,'persistence')
 select('reviewFilter','miss')
 assert(current.id===key&&activeRows.length===1,'wrong notes')
 select('reviewFilter','past')
 assert(activeRows.length>0&&activeRows.every(r=>r.papers.length),'paper links')
 select('reviewFilter','new')
 assert(!activeRows.some(r=>r.id===key),'unseen')
 select('reviewFilter','due')
 assert(!current,'too early')
 records[key].due=Date.now()-1
 select('reviewFilter','due')
 assert(current.id===key,'due')
 remember([current],false)
 select('reviewFilter','weak')
 assert(current.id===key,'weak')
 remember([current],true);remember([current],true)
 select('reviewFilter','miss')
 assert(!current,'mastered mistakes')
 select('reviewFilter','')
 const ids=new Set(activeRows.map(r=>r.id))
 assert(ids.size===checked&&courseDeck(activeRows).length===checked,'cycle')
 const ordered=courseDeck(activeRows)
 assert(new Set(ordered.map(r=>r.id)).size===checked,'unique')
 const a=ordered[0],b=ordered[1]
 remember([a,b],false)
 assert(records[a.id].pending&&records[b.id].pending,'ambiguous group')
 remember([a,b],false,[true,false])
 assert(!records[a.id].pending&&records[b.id].misses>=1,'pair')
 assert(L('progressRows').children.length===6,'stats')
 const old=localStorage.getItem(progressKey)
 window.confirm=()=>false;L('clearStudy').click()
 assert(localStorage.getItem(progressKey)===old,'cancel reset')
 window.confirm=()=>true;L('clearStudy').click()
 assert(!Object.keys(records).length,'reset')
 document.body.textContent='TEST '+JSON.stringify({stats,counts,checked,questionsSeen,pairs,cases:cases.size,schedules,progress:'pass'})
}catch(e){document.body.textContent='FAIL '+e.stack}
</script>
"@
Set-Content law-check.html $test -Encoding utf8


