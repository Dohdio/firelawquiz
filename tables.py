from pathlib import Path
import pymupdf
for f in Path('근거').glob('*/*.pdf'):
 try:
  with pymupdf.open(f) as doc:
   f.with_suffix('.txt').write_text('\n'.join(page.get_text() for page in doc),encoding='utf8')
 except Exception as e:print(f,e)
