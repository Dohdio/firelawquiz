$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
$test=(Get-Content index.html -Raw -Encoding utf8).Replace('<script src="bank.js">','<script>Object.defineProperty(window,"localStorage",{value:{getItem:()=>null,setItem:()=>{}}})</script><script src="bank.js">')
$test+=@"
<script>
try{
 const assert=(v,m)=>{if(!v)throw Error(m)}
 const stats={},counts={},cases=new Set()
 let checked=0,questionsSeen=0,pairs=0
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
 document.body.textContent='TEST '+JSON.stringify({stats,counts,checked,questionsSeen,pairs,cases:cases.size})
}catch(e){document.body.textContent='FAIL '+e.stack}
</script>
"@
Set-Content law-check.html $test -Encoding utf8

