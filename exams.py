"""Archive of public papers. Excludes 경채. Confirm headings separately."""
from bs4 import BeautifulSoup
from pathlib import Path
import re,urllib.request as u,hashlib,csv,pymupdf
base='https://www.bomgichul.com'
root=Path('기출')
root.mkdir(exist_ok=True)
def get(url):
 import subprocess;return subprocess.check_output(['curl.exe','-fsSL','--max-time','25',url])
def soup(url):
 return BeautifulSoup(get(url),'html.parser',from_encoding='utf8')
with (root/'목록.csv').open('w',encoding='utf-8-sig',newline='') as f:
 w=csv.writer(f);w.writerow(['파일','자료실','PDF','SHA256'])
 for page in range(1,9):
  doc=soup(base+'/firefighter/archive'+(f'?page={page}' if page>1 else ''))
  for a in doc.select('a[href^="/firefighter/archive/"]'):
   title=a.get_text()
   if '경채' in title or not re.search(r'202[0-6]년',title) or not ('최종정답' in title or '소방관계법규' in title and '문제지' in title):continue
   url=base+a['href']
   try:
    link=soup(url).select_one('a[download]')
    if not link:continue
    name=link['download']
    if not re.fullmatch(r'202[0-6]-[가-힣a-z0-9-]+\.pdf',name) or '경채' in name:continue
    target=link['href']
    if not target.startswith('https://dedanykawvrxpnmzanuk.supabase.co/storage/v1/object/public/archive/'):continue
    path=root/name
    data=path.read_bytes() if path.exists() else get(target)
    if not data.startswith(b'%PDF'):continue
    path.write_bytes(data)
    w.writerow([name,url,target,hashlib.sha256(data).hexdigest()]);f.flush()
    with pymupdf.open(path) as pdf:
     t='\n'.join(p.get_text() for p in pdf)
     path.with_suffix('.txt').write_text(t,encoding='utf8')
     print(name,len(t),t[:42],flush=True)
   except Exception as e:print(e)

