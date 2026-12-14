"""Local audit. Exact checks cannot establish legal equivalence of paraphrases."""
from pathlib import Path
import re,json,csv,hashlib,zipfile,collections
def parse(text):return json.loads(text.strip()[9:-2])['files']
def norm(t):return re.sub(r'[\s,ㆍ·]','',t)
files=parse(Path('bank.js').read_text(encoding='utf-8-sig'))
def key(f,r):return f['name'],r['ref'],r['line'],r['pos'],r['word']
backup=Path('../firelawquiz-before-20261214205909.zip')
if backup.exists():
 with zipfile.ZipFile(backup) as z:
  assert z.testzip()==None
  old=parse(z.read('bank.js').decode('utf-8-sig'))
  prior={key(f,r) for f in old for r in f['rows']}
  now={key(f,r) for f in files for r in f['rows']}
  print('원본 보존',len(prior&now),'미일치',len(prior-now),'신규',len(now-prior))
issues=[];ids=set();count=0;table=0
for f in files:
 lines={norm(r['line']) for r in f['rows']}
 for r in f['rows']:
  i=r['pos'];word=r['word'];stem=r['line'];code=r['id']
  assert code not in ids;ids.add(code)
  assert stem[i:i+len(word)]==word
  mask=stem[:i]+stem[i+len(word):]
  assert not r['blank'] or word not in mask
  if r.get('table'):table+=1
  for alt in r['wrong']:
   count+=1
   changed=norm(stem[:i]+alt+stem[i+len(word):])
   assert changed!=norm(stem)
   if changed in lines:issues.append([code,f['name'],r['ref'],word,alt,'다른 정문과 일치'])
   if re.fullmatch(r'\d+(일|명|회|인|개월|시간|년|배|층)',word) and not alt.endswith(re.sub(r'^\d+','',word)):issues.append([code,f['name'],r['ref'],word,alt,'단위 확인'])
   if r.get('quote') and re.search(r'(?<!\d)\d+\s*(명|개|년|배|일|개월|층)\s*이상\s*\d+\s*\1\s*(?:이하|미만)',changed):
    for m in re.finditer(r'(\d+)(명|개|년|배|일|개월|층)이상(\d+)\2(이하|미만)',changed):
     if int(m[1])>=int(m[3]):issues.append([code,f['name'],r['ref'],word,alt,'범위 역전 가능'])
print('ID',len(ids),'오답',count,'신규 별표',table,'주의',len(issues))
with Path('오답검토.csv').open('w',encoding='utf-8-sig',newline='') as f:
 w=csv.writer(f);w.writerow(['ID','법령','조문','정답','오답','검토']);w.writerows(issues)
for p in Path('근거').glob('*/목록.json'):
 m=json.loads(p.read_text(encoding='utf8'))
 for t in m['tables']:
  assert hashlib.sha256((p.parent/t['file']).read_bytes()).hexdigest()==t['sha']

