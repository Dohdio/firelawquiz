async function scan(force=false){
 if(!folder||busy)return
 busy=true
 const dir=folder
 try{
  const next=new Map()
  for await(const [name,h] of dir.entries()){
   if(h.kind!=='file'||name.startsWith('~$'))continue
   let file
   try{
    file=await h.getFile()
    const key=file.size+'-'+file.lastModified
    if(!force&&cache.get(name)?.key===key){next.set(name,cache.get(name));continue}
    if(!/\.(pdf|hwpx?|docx|txt|md)$/i.test(name))throw Error('지원하지 않는 형식')
    const rows=questions(await extract(file),classify(name))
    next.set(name,{key,rows,msg:rows[0]?.ref?new Set(rows.map(r=>r.ref.split('제')[1].split(' ')[0])).size+'개 조문 · '+rows.length+'개 출제 포인트':rows.length?rows.length+'문장':'출제 가능한 문장 없음 · 스캔본은 문자 인식 필요'})
   }catch(e){next.set(name,{key:file&&file.size+'-'+file.lastModified,rows:[],msg:'읽기 실패 · '+e.message})}
  }
  displayBank(next,force)
 }finally{busy=false}
}
