"""Run after manual HWP compilation. Standard library, UTF-8."""
import json,re,hashlib,csv,collections,datetime
from pathlib import Path
from appendix import supplement
def clean(s):
 return re.sub(r'[\s,ㆍ·]','',s)
def read(p):
 return p.read_text(encoding='utf-8-sig')
def digest(s):
 return hashlib.sha256(s.encode()).hexdigest()[:24]
def parse(text):
 stack=[]
 for raw in re.split(r'(?m)^부\s*칙',text)[0].splitlines():
  s=' '.join(re.sub(r'<[^>]*>','',raw).split())
  if not s or s.startswith('['):continue
  head=re.match(r'(제\d+조(?:의\d+)?)\s*\(([^)]+)\)\s*',s)
  if head:
   article,title=head.groups()
   s=s[head.end():]
   stack=[(article,'')]
  elif re.match(r'제\d+(?:장|절|관|조(?:의\d+)? 삭제)',s):
   stack=[];continue
  if not stack or not s:continue
  depth=0
  if '①'<=s[0]<='⑳':
   depth,key,s=1,'제%d항'%(ord(s[0])-9311),s[1:].strip()
  elif m:=re.match(r'(\d+(?:의\d+)?)\.\s*',s):
   depth,key,s=2,'제'+m[1]+'호',s[m.end():]
  elif m:=re.match(r'([가-하])\.\s*',s):
   depth,key,s=3,m[1]+'목',s[m.end():]
  elif m:=re.match(r'(\d+\))\s*',s):
   depth,key,s=4,m[1],s[m.end():]
  elif head:key=article
  else:continue
  stack=stack[:depth]
  while len(stack)<depth:stack.append(('',''))
  stack.append((key,s))
  if not s or s.startswith('삭제'):continue
  yield ''.join(k for k,v in stack)+' ('+title+')',title,s,'\n'.join(v for k,v in stack if v),depth

def points(ref,title,s,source,depth):
 # Preserve parent conditions and the full subparagraph. Only replace the target in the leaf.
 if len(source)>460 or '별지' in s and '서식' in s and not re.search('이내|이상|미만|전까지',s):return
 if depth<2 and not s.endswith('다.'):return
 if depth>=2 and (source==s or '다음 각' in s or s.endswith(('다음과 같다.','다음과 같다'))):return
 line='【'+title+'】 '+source
 def make(kind,m,opts,tip):
  word=m[0]
  if line.count(word)!=1:return
  wrong=[w for w in opts if clean(w)!=clean(word) and w not in source]
  if not wrong:return
  yield dict(ref=ref,source=source,line=line,pos=line.rindex(word),word=word,wrong=wrong,kind=kind,tip=tip,quote=True)
 for m in re.finditer(r'(?<![제\d.,만천백])([1-9]\d{0,3})(개월|시간|분간|일|년|회|명|인|층|세대|배|미터|제곱미터|퍼센트|톤)(?!반|정|자|용|부|시|반|의\d)',s):
  num,unit=m.groups()
  tail=s[m.end():]
  if unit in ['년','일'] and (int(num)>365 or re.search(r'\d월\s*$',s[:m.start()])):continue
  if not re.match(r'\s*(이상|이하|초과|미만|이내|이전|전|마다|간|동안|부터|까지|당|이내|후|으로|로 |을 |를 |[.,)]|에 |과 |또는|이 되|$)',tail):continue
  values={'일':[3,5,7,10,14,15,20,30,60,90,120,180,365],'시간':[1,2,3,4,6,8,12,16,20,24,48,72],'개월':[1,2,3,4,6,9,12,18,24,36],'층':[3,4,5,6,10,11,16,20,30,50],'제곱미터':[30,50,100,150,200,300,500,600,1000,1500,2000,3000,5000],'퍼센트':[5,10,20,25,30,40,50,60,70,75,80,90,100]}.get(unit,[1,2,3,4,5,6,7,8,10,12,15,20,25,30,40,50,60,100,200,300,500,1000])
  opts=[str(v)+unit for v in sorted(values,key=lambda n:abs(n-int(num))) if v!=int(num) and 0.2<=v/int(num)<=5][:3]
  yield from make('기간과 횟수' if unit in ['일','개월','회','년','시간','분간'] else '수량 기준',m,opts,'기산점과 단위를 포함해 원문에 적힌 정확한 수치를 확인하세요.')
 for m in re.finditer(r'(?<=\d)(?:제곱미터|미터|명|층|배|세대|톤|시간|년|개월|일|회|퍼센트)\s*(이상|이하|초과|미만)',s):
  exact=re.search('(이상|이하|초과|미만)$',m[0])
  if exact[0]+'의' in s and '징역' in s:continue
  yield from make('경계값',exact,[dict(이상='초과',초과='이상',미만='이하',이하='미만')[exact[0]]],'이상·이하는 기준값을 포함하고 초과·미만은 제외합니다.')
 if depth<2:
  for m in re.finditer(r'(?:소방청장|소방본부장|소방서장|소방관서장|시ㆍ도지사|행정안전부장관)(?:이|에게|을 거쳐)(?= |$)',s):
   if m[0].endswith('이') and not re.match(r' (?:정하|정한|정해|정한다|고시|인정|지정)',s[m.end():]):continue
   if re.search('(?:또는|및|,|이나) $',s[:m.start()]):continue
   tail=re.search('이$|에게$|을 거쳐$',m[0])[0]
   opts=[x+tail for x in ['소방청장','소방본부장','소방서장','행정안전부장관']]
   yield from make('보고·지정 권한',m,opts,'보고를 받거나 기준을 정하는 주체를 법문과 대조하세요.')
 if depth<2 and (m:=re.match(r'(?:소방청장|소방본부장|소방서장|소방관서장|시ㆍ도지사|행정안전부장관)(?:은|는)(?= )',s)):
  yield from make('행정 주체',m,['소방청장은','시ㆍ도지사는','소방본부장은','소방서장은','행정안전부장관은'],'조문에 명시된 주체를 묻습니다. 위임·위탁에 따른 실제 처리기관과 구별하세요.')
 for m in re.finditer(r'(?<![가-힣])(?:허가를|인가를|승인을)(?= 받)',s):
  yield from make('행정 절차',m,['허가를','인가를','승인을'],'조문이 명시한 사전 절차의 종류를 구별하세요.')
 if depth<2 and (m:=re.search(r'(?:하여야 한다|해야 한다|할 수 있다)\.$',s)) and not re.search('아니|노력|제외|다음 각|단서|다만|이 경우|불구하고',s):
  yield from make('의무와 재량',m,['하여야 한다.' if '수 있' in m[0] else '할 수 있다.'],'할 수 있다는 재량, 하여야 한다는 의무를 나타냅니다.')
def mark(r):
 if r.get('rank'):return r['rank']
 if r.get('extra') or r.get('table') or '벌칙' in r['kind'] or '제재' in r['kind']:return 'S'
 if r.get('focus') or re.search('기간|경계|수량|기한|주체|정의|선임|취소|과태료|교육|자격|벌금|예외',r['kind']+r['ref']):return 'A'
 if re.search('서식|수수료|준용|정관|회계|실태조사|위임 형식',r['ref']+r['kind']):return 'C'
 return 'B'
def report(name,header,data):
 with Path(name+'.csv').open('w',encoding='utf-8-sig',newline='') as f:
  w=csv.writer(f);w.writerow(header.split());w.writerows(data)
def run():
 import sys
 path=Path(sys.argv[1] if len(sys.argv)>1 else 'bank.js')
 bank=json.loads(read(path).strip()[9:-2])
 audit=[];checks=[];stats=[];tables=[];allrows=[];seen=set()
 for file in bank['files']:
  name=file['name'];law=name.split('(')[0];level=law.split()[-1] if law.endswith(('시행령','시행규칙')) else '법률'
  date=name.split('(')[-1][:8]
  root=Path('근거')/(law+'_'+date)
  if not (root/'목록.json').exists():
   print('별도 대조 필요',name)
   for r in file['rows']:
    if r.get('ref'):
     r.update(rank=mark(r),id=digest('|'.join([law,r['ref'],clean(r['line']),r['word']])))
   continue
  meta=json.loads(read(root/'목록.json'))
  assert meta['law']==law and meta['date']==date
  assert hashlib.sha256((Path('자료')/name).read_bytes()).hexdigest().upper()==file['hash'][:64],name
  text=read(root/'본문.txt')
  body=clean(re.sub('<[^>]*>','',re.split(r'(?m)^부\s*칙',text)[0]))
  rows=[r for r in file['rows'] if not r.get('added')]
  before=len(rows)
  old={r['ref'] for r in rows}
  original={p['ref'] for p in file['passages']}
  known=collections.defaultdict(set)
  for r in rows:known[r['ref']].add(clean(r['word']))
  entries={}
  parts=list(parse(text))
  for idx,(ref,title,s,source,depth) in enumerate(parts):
   if depth<2 and re.search(r'다음 각\s*[호목]',s):
    children=[]
    for child,_,v,_,d in parts[idx+1:]:
     if d<2:break
     children.append(v)
    if not children:continue
    full=source+'\n'+'\n'.join(children)
   else:full=source
   ref=level+' '+ref
   entries[ref]=(s,source)
   if not all(clean(v) in body for v in source.splitlines()):continue
   if len(full)>430:continue
   for r in points(ref,title,s,source,depth):
    if full!=source:
     if full.count(r['word'])!=1:continue
     r['source']=full
     r['line']+='\n'+'\n'.join('• '+v for v in children)
    word=clean(r['word'])
    if any((word[0].isdigit() and re.search(r'(?<!\d)'+re.escape(word),other)) or (word.endswith('인') and word[:-1]+'명' in other) or word==other or (word[0].isdigit() and other.startswith(word)) or other.rstrip('은는')==word.rstrip('은는') or ('한다' in word and '의무' in other) for other in known[ref]):continue
    if r['kind'] in ('행정 주체','보고·지정 권한') and any(re.sub('(에게|을거쳐|은|는|이)$','',word)==re.sub('(에게|을거쳐|은|는|이)$','',other) for other in known[ref]):continue
    if r['kind']=='의무와 재량' and any(x['ref']==ref and x['kind']=='의무와 재량' for x in rows):continue
    known[ref].add(word)
    rows.append(dict(r,added=True,level=level,blank=len(r['wrong'])>=3))
  from core import manual
  for custom in manual(law,entries,level):
   # Prefer a specific authored stem to an extraction of the same fact.
   def equivalent(r):
    if not r.get('quote') or r['ref']!=custom['ref']:return False
    word=clean(r['word']).rstrip('은는')
    return word==custom['word'] or (word[0].isdigit() and clean(custom['word']).startswith(word))
   rows=[r for r in rows if not equivalent(r)]
   rows.append(custom)
  if law=='위험물안전관리법 시행규칙':
   for ref,(s,source) in entries.items():
    m=re.match(r'시행규칙 제3조제([1-4])항(제[1-8]호)? ',ref)
    if not m:continue
    para=int(m[1])
    if para in (1,3) and not m[2]:continue
    item={2:'염소화규소화합물',4:'할로젠간화합물'}.get(para,s)
    assert item in source
    group=[1,3,5,6][para-1]
    line=f'시행규칙이 품명을 지정한 {item}의 유별은 '
    rows.append(dict(ref=ref,source=source,level=level,kind='위임 품명',word=f'제{group}류',line=line+f'제{group}류이다.',pos=len(line),wrong=[f'제{x}류' for x in [1,3,5,6] if x!=group],blank=True,focus=True,added=True,exam='2025 공채 25번 · 위임 품명 구분',tip='시행령 별표 1의 위임을 받은 시행규칙 제3조를 확인하세요.'))
  for r in supplement(root,meta):
   rows.append(dict(r,added=True,level=level,blank=len(r['wrong'])>=3,focus=True))
  for t in meta['tables']:
   pdf=t.get('file')
   if pdf:assert hashlib.sha256((root/pdf).read_bytes()).hexdigest()==t['sha']
   tables.append([law,date,t['title'],pdf or '미확보',sum(bool(pdf) and r.get('table')==pdf or (bool(r.get('extra')) and pdf=='별표3.pdf') for r in rows),t.get('url')])
  for r in rows:
   if r.get('extra'):
    pdf=root/'별표3.txt'
    pins=json.loads(read(Path('pins.json')))
    assert pins[pdf.as_posix()]==hashlib.sha256(pdf.read_bytes()).hexdigest()
    a,b={'1가':(4,6),'1나':(7,8),'2가':(10,12),'2나':(13,14),'2다(1)':(16,16),'2다(2)':(17,17),'2다(5)':(21,22)}[r['ref'].split()[-1]]
    r['source']='\n'.join(read(pdf).splitlines()[a-1:b])
   ref=r['ref'];word=r['word'];pos=r['pos'];line=r['line']
   # A statutory alternative can be true by itself. Do not grade a subset as false.
   if r['kind']=='위반행위별 벌칙 및 과태료':
    r['wrong']=['5년 이하의 징역 또는 5천만원 이하의 벌금'
                if (x in word or word in x) and '벌금' in word else x
                for x in r['wrong']]
   # Keep the upper limit strictly above the lower limit in distractors.
   lower=re.search(r'(\d+)명 이상\s*$',line[:pos])
   if lower and re.fullmatch(r'\d+명 이하',word):
    for j,x in enumerate(r['wrong']):
     if re.fullmatch(r'\d+명 이하',x) and int(x[:-4])<=int(lower[1]):
      r['wrong'][j]=next(f'{n}명 이하' for n in [9,8,12,10,15,20]
                          if n>int(lower[1]) and f'{n}명 이하' not in [word,*r['wrong']])
   assert line[pos:pos+len(word)]==word and len(set(map(clean,[word]+r['wrong'])))==len(r['wrong'])+1
   assert r['wrong'] and (not r['blank'] or len(r['wrong'])>=3 and word not in line[:pos]+line[pos+len(word):])
   # Wording-only revisions keep the original progress and exam-link key.
   key=digest('|'.join([law,ref,clean(r.pop('previous_line',line)),word]))
   assert key not in seen;seen.add(key)
   from paper_links import mapping
   r.update(id=key,rank=mark(r))
   r['papers']=[n.replace('-','년 ')+'번' for n,codes in mapping.items() if key[:9] in codes.split()]
   if len(r['papers'])>1:r['rank']='S'
   if r.get('table') and not r.get('exam') and r['kind']=='위험물의 품명과 지정수량' and '유별은' in line:r['rank']='A'
   flags=[]
   if r.get('quote'):assert word in r['source']
   if r.get('table'):
    assert r['source'] and all(v in read(root/r['table'].replace('.pdf','.txt')) for v in r['source'].splitlines())
   if not (r.get('table') or r.get('extra')):
    if ref not in entries:flags.append('조문 색인 확인')
    elif clean(entries[ref][0]) not in clean(r['source']):flags.append('근거 범위')
    if not all(clean(v) in body for v in r['source'].splitlines()):flags.append('원문 연속 일치 안 함')
    if clean(word) not in clean(r['source']):flags.append('요약 정답')
   if r.get('table') or r.get('extra'):flags.append('표 조건·비고 재검토')
   if word in line[:pos]+line[pos+len(word):]:flags.append('반복 표현')
   checks.append([law,ref,key,r['kind'],word,' / '.join(r['wrong']),r['rank'],' · '.join(flags) or '형식 통과',line,'선지 의미 검토 필요'])
  after={r['ref'] for r in rows}
  for ref in sorted(set(entries)|original):
   s=entries.get(ref,('색인 확인 필요',))[0]
   reason='기존' if ref in old else '추가' if ref in after else '저우선 · 위임 목적' if '(목적)' in ref and level!='법률' else '저우선 · 서식 절차' if '서식' in s and not re.search('이내|까지|이상',s) else '보류 · 단서/예외' if re.search('다만|제외|불구',s) else '보류 · 하위 목록과 함께 검토' if '다음 각' in s else '보류 · 독립 문항 설계 필요'
   audit.append([law,ref,int(ref in original),reason,s])
  stats.append([law,date,before,len(rows),len(rows)-before,len(original),len(original-old),len((original-old)&after),len(entries),sum(r['blank'] for r in rows),*[sum(r['rank']==g for r in rows) for g in 'SABC']])
  file.update(rows=rows,msg=f'{len(rows)}개 출제 포인트 · 시행 {date}',seq=meta['seq'])
  allrows.extend(rows)
 report('원문검토','법령 조문 기존복습원문 분류 본문',audit)
 report('검증목록','법령 조문 ID 유형 정답 오답 등급 점검 지문 잔여검토',checks)
 report('별표현황','법령 시행일 제목 PDF 반영수 출처',tables)
 report('법령통계','법령 시행일 전 후 추가 기존원문 미출제 신규반영 조항호목 빈칸 S A B C',stats)
 report('유형통계','유형 수',collections.Counter(r['kind'] for r in allrows).most_common())
 print('전 후 추가 원문 미출제 신규반영 조항호목 빈칸 S A B C',*[sum(col) for col in list(zip(*stats))[2:]])
 print(collections.Counter(c[7] for c in checks).most_common(10))
 temp=path.with_suffix('.tmp')
 temp.write_text('loadBank('+json.dumps(bank,ensure_ascii=False,separators=(',',':'))+');',encoding='utf-8-sig')
 temp.replace(path)
if __name__=='__main__':run()

