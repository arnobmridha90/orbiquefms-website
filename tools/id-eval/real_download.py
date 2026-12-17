# Downloads the ID photos saved with bookings (through the temporary read-only function, see README) to /tmp/idreal/www/r1
# and writes cases.json (the answer key) and /tmp/idreal/known.json. Needs /tmp/idreal/list.json (?what=list) and /tmp/idreal/token.
# FN_URL=https://<project>.supabase.co/functions/v1/tmp-id-eval-read python3 -I real_download.py
import json, os, sys, subprocess, urllib.request, concurrent.futures as cf
base='/tmp/idreal'; out=base+'/www/r1'; os.makedirs(out, exist_ok=True)
tok=open(base+'/token').read().strip()
d=json.load(open(base+'/list.json'))
cust={c['id']:c for c in d['customers']}
def kind_for(slot,c):
    if slot=='licence': return 'licence'
    nat=(c.get('nationality') or '').lower()
    return 'ic' if (c.get('ic') and nat in ('malaysian','')) else 'passport'
jobs=[];seen=set()
for b in d['bookings']:
    c=cust.get(b.get('cust')); docs=b.get('docs') or {}
    if not c or not isinstance(docs,dict): continue
    for slot in ('icFront','licence'):
        v=docs.get(slot)
        if not isinstance(v,str) or not v.startswith('file:'): continue
        p=b['org']+'/'+v[5:]
        if p in seen: continue
        seen.add(p); jobs.append((p,slot,c))
print(len(jobs),'files')
def get(j):
    p,slot,c=j; fn=p.split('/')[-1]; dst=out+'/'+fn
    if not os.path.exists(dst):
        req=urllib.request.Request(os.environ['FN_URL']+'?what=file&path='+urllib.parse.quote(p),headers={'x-eval-token':tok})
        try:
            with urllib.request.urlopen(req,timeout=120) as r: open(dst,'wb').write(r.read())
        except Exception as e: return None
    if fn.lower().endswith('.pdf'):
        jp=dst[:-4]+'.jpg'
        if not os.path.exists(jp): subprocess.run(['pdftoppm','-jpeg','-r','200','-singlefile',dst,dst[:-4]],capture_output=True)
        if not os.path.exists(jp): return None
        fn=fn[:-4]+'.jpg'
    k=kind_for(slot,c)
    return {'file':fn,'kind':k,'name':c.get('name',''),'ic':c.get('ic',''),'passport':(c.get('passport') or '').upper().replace(' ',''),'licenceExp':c.get('licenceExp',''),'cust':c['id'],'org':b_org(p)}
def b_org(p): return p.split('/')[0]
import urllib.parse
with cf.ThreadPoolExecutor(8) as ex: res=list(ex.map(get,jobs))
cases=[r for r in res if r]; print(len(cases),'ok', len(jobs)-len(cases),'failed')
json.dump(cases,open(out+'/cases.json','w'))
known=[{'id':c['id'],'name':c.get('name',''),'ic':c.get('ic',''),'passport':(c.get('passport') or '')} for c in d['customers']]
json.dump(known,open(base+'/known.json','w'))
import collections; print(collections.Counter(c['kind'] for c in cases))
