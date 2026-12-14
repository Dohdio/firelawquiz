"""Manual snapshot only. Run in project directory, with beautifulsoup4."""
import urllib.request as u,urllib.parse as p,re,json,hashlib,time
from pathlib import Path
from bs4 import BeautifulSoup
root=Path('근거')
root.mkdir(exist_ok=True)
def get(url):
 for retry in range(3):
  try:
   with u.urlopen(p.quote(url,safe=':/?&='),timeout=18) as r:return r.read()
  except Exception:
   if retry==2:raise
   time.sleep(2)
for f in sorted(Path('자료').glob('*.hwp')):
 law=f.name.split('(')[0]
 try:
  html=get('https://www.law.go.kr/법령/'+law).decode()
  seq,date,lid=[re.search(f'name="{k}" value="(\\d+)"',html)[1] for k in ('lsiSeq','efYd','lsId')]
  url=f'https://www.law.go.kr/LSW/lsInfoR.do?lsiSeq={seq}&lsId={lid}&efYd={date}&ancYnChk=0'
  soup=BeautifulSoup(get(url),'html.parser',from_encoding='utf-8')
  folder=root/(law+'_'+date)
  folder.mkdir(exist_ok=True)
  articles=[x.get_text().strip() for x in soup.select('p[class^=pty]')]
  if not articles:raise ValueError(url)
  (folder/'본문.txt').write_text('\n'.join(articles),encoding='utf8')
  meta=dict(law=law,date=date,seq=seq,url=url,tables=[])
  for a in soup.select('li a[onclick^=bylInfoDiv]'):
   title=a.get_text(strip=True)
   if not title.startswith('[별표'):continue
   pdf=a.parent.select_one('img[alt^="PDF"]')
   item=dict(title=title)
   meta['tables'].append(item)
   if not pdf:continue
   link=p.urljoin(url,pdf.parent['href'])
   item['url']=link
   name=title.split(']')[0][1:].replace(' ','')+'.pdf'
   if not re.fullmatch(r'별표[0-9의]*\.pdf',name):continue
   try:
    path=folder/name
    b=path.read_bytes() if path.exists() else get(link)
    if not b.startswith(b'%PDF'):raise ValueError(link)
    path.write_bytes(b)
    item.update(file=name,sha=hashlib.sha256(b).hexdigest())
   except Exception as e:print(title,e)
  (folder/'목록.json').write_text(json.dumps(meta,ensure_ascii=False,indent=2),encoding='utf8')
  print(law,date,len(articles),len(meta['tables']),flush=True)
 except Exception as e:print(law,e,flush=True)

