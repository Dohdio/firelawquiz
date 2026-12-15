"""Offline risk screening. Run with python -X utf8 precision_check.py. No bank writes."""
import hashlib,json,re,collections,unicodedata
import xml.etree.ElementTree as ET
from pathlib import Path
from enrich import parse,read,report
def norm(t):
 t=unicodedata.normalize('NFC',t).replace('·','ㆍ').replace('ᆞ','ㆍ')
 return re.sub(r'(?<=\d),(?=\d{3}(?:\D|$))','',re.sub(r'\s+','',t))
def unit(t):
 t=norm(t).replace('제곱미터','㎡').replace('센티미터','cm').replace('밀리미터','mm').replace('미터','m')
 t=re.sub(r'(\d+)년(?!도)',lambda m:str(int(m[1])*12)+'개월',t)
 t=re.sub(r'(\d+)천(?=㎡|원)',lambda m:str(int(m[1])*1000),t)
 return t
def token(s):
 return re.findall(r'(?<![제\d])\d+(?:\.\d+)?(?:개월|일|명|층|배|세대|회|시간|분|m|mm|cm|㎡|리터|킬로그램|만원)(?:이상|이하|미만|초과|이내)?',unit(s))
def table_match(r):
 # Reconstruct the row from the PDF text rather than the authored answer list.
 src=norm(r['source']).replace('ㆍ','').replace(',','')
 word=norm(r['word'])
 if r['kind']=='특수가연물의 수량':
  name=norm(r['ref'].split(' ',2)[2]).split('(')[0].replace('ㆍ','')
  name={'사류':'사류(絲類)','발포시킨고무류플라스틱류':'발포시킨것','발포시키지않은고무류플라스틱류':'그밖의것'}.get(name,name)
  return name+word in src
 if r['kind']!='위험물의 품명과 지정수량':return None
 group=re.search(r'제[1-6]류',src)[0]
 if group not in r['ref']:return False
 if '성질란' in r['line']:return group+word+'1.' in src
 if '종의 지정수량' in r['line']:
  return re.search(r'제\d종',r['line'])[0]+':'+word in src
 name=norm(r['ref'].split(' ',3)[-1]).replace('ㆍ','및').replace('제외)','을제외한다)')
 if '석유류(' in name:
  oil,sol=name.rstrip(')').split('(')
  part=src.split(oil,1)[1].split('리터',2)
  row=sol+part[0].split(sol)[-1]+'리터' if sol.startswith('비') else part[1]+'리터'
  if '유별은' in r['line']:return word==group and row.startswith(sol)
  return row==sol+word
 if '유별은' in r['line']:return word==group and '.'+name in src
 return '.'+name+word in src
def check():
 files=json.loads(read(Path('bank.js')).strip()[9:-2])['files']
 log=[];flags=[];counts=collections.Counter();groups=collections.defaultdict(list)
 for file in files:
  name=file['name'];law=name.split('(')[0];root=Path('근거')/(law+'_'+name.split('(')[-1][:8])
  meta=json.loads(read(root/'목록.json'))
  assert meta['seq']==file['seq'] and meta['law']==law
  data=(Path('자료')/name).read_bytes()
  # Git may check out the original CRLF HWPML as LF.
  variants=[data]
  if b'\r' not in data:variants.append(data.replace(b'\n',b'\r\n'))
  if not any(hashlib.sha256(b).hexdigest().upper()==file['hash'][:64] for b in variants):
   raise ValueError('원본 해시 불일치: '+name)
  hwp='\n'.join(''.join(p.itertext()).strip() for p in ET.fromstring(data).findall('.//BODY//P'))
  clauses={ref:s for ref,_,s,_,_ in parse(hwp)}
  body=' '.join(re.sub('<[^>]*>','',re.split(r'(?m)^부\s*칙',hwp)[0]).split())
  raw=read(root/'본문.txt');index={ref:(s,src) for ref,_,s,src,_ in parse(raw)}
  corpus=norm(re.sub('<[^>]*>','',re.split(r'(?m)^부\s*칙',raw)[0]))
  statements={unit(r['line']) for r in file['rows']}
  for r in file['rows']:
   ref=r['ref'];w=r['word'];l=r['line'];s=r['source'];i=r['pos'];a=r['wrong']
   left,right=l[:i],l[i+len(w):];issues=[];notes=[]
   assert left+w+right==l and len(a)>0
   if r['level']!=('시행규칙' if law.endswith('시행규칙') else '시행령' if law.endswith('시행령') else '법률'):issues.append('법령 단계')
   if r.get('table') or r.get('extra'):
    tab=r.get('table') or '별표3.pdf'
    table=read(root/tab.replace('.pdf','.txt'))
    if tab[:-4] not in norm(ref) or not all(norm(v) in norm(table) for v in s.splitlines()):issues.append('별표 근거')
    mode='별표'
    matched=table_match(r)
    if matched is False:issues.append('표 행 불일치')
    if matched:counts['표 행 대조']+=1
   else:
    base=ref.split(' ',1)[1]
    if base not in clauses or clauses[base] not in s:issues.append('HWP 조문 불일치')
    if any(v not in body for v in s.splitlines()):issues.append('HWP 근거 불일치')
    if l.startswith('【') and any(v.removeprefix('• ') not in s for v in l.partition('】 ')[2].splitlines()):
     issues.append('인용 지문 불일치')
    if base not in index or norm(index[base][0]) not in norm(s):issues.append('인용 조문')
    for v in s.splitlines():
     if norm(v) not in corpus:issues.append('원문 이탈');break
    mode='직접' if norm(w) in norm(s) else '요약'
   if unit(w) not in unit(s):notes.append('표현 변환')
   if w[0].isdigit() and re.search(r'[\d.,천만백억]$',left):issues.append('숫자 일부')
   if len(set(map(unit,[w]+a)))!=len(a)+1:issues.append('동치 보기')
   if r['blank'] and (len(a)<3 or unit(w) in unit(left+right)):issues.append('빈칸 정답 노출')
   if '징역' in s and '제재' in l and '징역' not in w:issues.append('법정형 일부')
   if '의무와 재량'==r['kind'] and not norm(s).endswith(norm(w)):issues.append('의무 종결어')
   if r.get('focus') and re.search('다만|제외|불구하고|한정',s) and not re.search('제외|다만|원칙|특례|특별|예외|경우|한정',l):notes.append('단서 대조')
   if r.get('focus') and not r.get('table') and not r.get('extra') and token(w) and not all(t in unit(s) for t in token(w)):notes.append('수치 표현')
   for x in a:
    changed=left+x+right
    if '벌금' in w and (x in w or w in x):issues.append('법정형 부분 중복')
    if unit(changed) in statements:issues.append('오답이 정문과 일치')
    if len(norm(changed))>15 and norm(re.sub('^【.*?】','',changed)) in corpus:issues.append('오답이 법문과 일치')
    if re.match(r'^\d',x) and re.match(r'^\d',w):
     for m in re.finditer(r'(\d+(?:\.\d+)?)(명|인|개월|배|층|시간|일|m|㎡|세대)(?:이상|초과)(\d+(?:\.\d+)?)\2(미만|이하)',unit(changed)):
      if float(m[1])>=float(m[3]):issues.append('범위 역전·퇴화')
   groups[law,unit(left+'□'+right)].append((r['id'],unit(w)))
   counts[mode]+=1;counts['오답']+=len(a)
   record=[law,ref,r['id'],r['rank'],mode,w,' / '.join(a),'·'.join(set(issues)) or '통과','·'.join(notes),l]
   log.append(record)
   if issues:flags.append(record)
 dup=[(law,stem,str(g)) for (law,stem),g in groups.items() if len(g)>1]
 report('정밀검증','법령 조문 ID 중요도 근거형식 정답 보기 기계검사 대조대상 지문',log)
 report('동일빈칸검사','법령 빈칸 ID와정답',dup)
 print(len(log),dict(counts),'경고',len(flags),'동일빈칸',len(dup))
 for x in flags[:12]:print(x[2][:8],x[5],x[7])
 if flags or dup:raise SystemExit(1)
if __name__=='__main__':check()

