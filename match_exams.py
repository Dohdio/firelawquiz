"""Join public answer keys by subject/booklet and index points for further review."""
from pathlib import Path
import csv,re,json,hashlib
from collections import defaultdict,Counter
def read(p):return p.read_text(encoding='utf-8-sig')
def load(p):return list(csv.DictReader(read(Path(p)).splitlines()))
root=Path('기출')
for item in load(root/'목록.csv'):
 assert hashlib.sha256((root/item['파일']).read_bytes()).hexdigest()==item['SHA256']
def get(year,kind):
 return next(root.glob(f'{year}*{kind}*.txt'))
letters='①②③④'
answers={};papers={}
for year in range(2020,2027):
 s=read(get(year,'최종정답'))
 assert '공개' in s
 s=s.split('소방관계법규',1)[1].strip()
 if year>=2025:
  assert '공개채용' in s[:25]
  nums=list(map(int,re.findall(r'(?m)^\d+$',s)))[:50]
  key=dict(zip(nums[::2],nums[1::2]))
  assert len(key)==25
  seq=[letters[key[n]-1] for n in range(1,26)]
 elif year>=2023:
  seq=[letters[int(n)-1] for n in s.split('행정법')[0].split()[:25]]
 else:
  if year<2022:assert s.startswith('A형')
  seq=re.findall('[①②③④]',s)[:20]
 assert len(seq)==(25 if year>=2023 else 20)
 answers[year]=seq
 if year>=2022:
  doc=read(get(year,'문제지'))
  parts=re.split(r'(?m)^(\d{1,2})\.(?!\d)',doc)
  assert list(map(int,parts[1::2]))==list(range(1,len(seq)+1)),year
  for n,body in zip(parts[1::2],parts[2::2]):papers[year,int(n)]=body
# Match a deliberately small, explicitly checked set of individual exam facts.
from paper_links import mapping
bank=json.loads(read(Path('bank.js')).strip()[9:-2])
rows=[r for f in bank['files'] for r in f['rows']]
index={r['id'][:9]:r for r in rows}
assert len(index)==len(rows)
def compact(s):return re.sub(r'[^가-힣0-9]','',s)
def grams(s):
 s=compact(s)
 return {s[i:i+6] for i in range(len(s)-5)}
groups=['기본','시설','공사','조사','위험','예방']
prefixes=['소방기본','소방시설 설치','소방시설공사','소방의 화재','위험물','화재의 예방']
byterm=defaultdict(list)
for f in bank['files']:
 group=next((g for g,p in zip(groups,prefixes) if f['name'].startswith(p)),None)
 for r in f['rows']:
  for term in grams(r['line']):byterm[term].append((group,r['id']))
def suggest(text,group):
 score=Counter()
 for term in grams(text):
  if len(byterm[term])>12:continue
  for family,key in byterm[term]:
   if family==group or group=='복수':score[key]+=1
 return ' '.join(k for k,n in score.most_common(3) if n>=3)
data=load('기출분석.csv')
assert len(data)==sum(map(len,answers.values()))
seen=set();matched=set();options=[]
for item in data:
 y=int(item['연도']);n=int(item['번호'])
 assert (y,n) not in seen;seen.add((y,n))
 key=answers[y][n-1]
 item['정답표']=key
 item['책형']='A형 기준 · 원본 미확보' if y<2022 else '공채'
 item['정답파일']=get(y,'최종정답').with_suffix('.pdf').name
 item['대조']='미기록' if item['재게시답']=='미기록' else '일치' if item['재게시답']==key else '차이 확인'
 ids=mapping.get(f'{y}-{n}','').split()
 item['연결ID']=' '.join(index[k]['id'] for k in ids if k in index)
 item['재검토ID']=' '.join(k for k in ids if k not in index)
 matched.update(k for k in ids if k in index)
 text=papers.get((y,n),'')
 item['문제지']=get(y,'문제지').with_suffix('.pdf').name if text else '재게시 웹 목록'
 if text:
  parts=re.split('([①②③④])',text)
  split=''.join(parts[1::2])==letters
  item['선지분리']='문자 분리' if split else '표·그림 수동 확인'
  if split:
   for label,value in zip(parts[1::2],parts[2::2]):
    options.append([y,n,label,'정답 선택지' if label==key else '비정답 선택지',suggest(value,item['과목분류']),'표·조합·부정형은 원본 확인'])
  item['후보ID_미검증']=suggest(text,item['과목분류'])
with Path('기출대조.csv').open('w',encoding='utf-8-sig',newline='') as f:
 w=csv.DictWriter(f,fieldnames=list(data[-1]));w.writeheader();w.writerows(data)
with Path('선지대조후보.csv').open('w',encoding='utf-8-sig',newline='') as f:
 w=csv.writer(f);w.writerow(['연도','번호','선택지','채점위치','유사문구ID_미검증','비고']);w.writerows(options)
print(len(seen),len(papers),len(options),len(matched),len(mapping),Counter(r['대조'] for r in data))

