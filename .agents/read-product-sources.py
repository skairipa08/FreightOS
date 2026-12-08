from pathlib import Path
from zipfile import ZipFile
from xml.etree import ElementTree as E
from pypdf import PdfReader
base=Path(r'C:\Users\Administrator\Downloads')
file=base/'FreightOS_Urun_Envanteri_v2_0.xlsx'
ns={'m':'http://schemas.openxmlformats.org/spreadsheetml/2006/main','r':'http://schemas.openxmlformats.org/officeDocument/2006/relationships'}
with ZipFile(file) as z:
 shared=[]
 if 'xl/sharedStrings.xml' in z.namelist():
  for si in E.fromstring(z.read('xl/sharedStrings.xml')).findall('m:si',ns):shared.append(''.join(n.text or '' for n in si.iter('{%s}t'%ns['m'])))
 wb=E.fromstring(z.read('xl/workbook.xml'))
 print('WORKBOOK')
 for i,sheet in enumerate(wb.findall('m:sheets/m:sheet',ns),1):
  path=f'xl/worksheets/sheet{i}.xml'
  if path not in z.namelist():continue
  root=E.fromstring(z.read(path));rows=[]
  for row in root.findall('m:sheetData/m:row',ns):
   cells=[]
   for cell in row.findall('m:c',ns):
    v=cell.find('m:v',ns);inline=cell.find('m:is',ns)
    value=(v.text if v is not None else ''.join(inline.itertext()) if inline is not None else '')
    if cell.get('t')=='s' and value:value=shared[int(value)]
    cells.append((cell.get('r'),value))
   if cells:rows.append(cells)
  print(sheet.get('name'),'rows',len(rows),'columns',max((len(x) for x in rows),default=0))
  for row in rows[:8]:print(row)
for name in ['FreightOS_Detayli_Urun_Agaci_v2_0.pdf','FreightOS_Avrupa_Pazar_Arastirmasi_2026-12.pdf','Freight OS için Derin Araştırma_ Yönetici Özeti.pdf']:
 reader=PdfReader(base/name)
 print('\nPDF',name,'pages',len(reader.pages))
 for i,page in enumerate(reader.pages[:3]):print('PAGE',i+1,(page.extract_text() or '')[:3500])
