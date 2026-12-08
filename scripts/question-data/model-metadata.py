#!/usr/bin/env python3
"""Read-only model/limit metadata. No inference, payments, limit changes or key output."""
import argparse,json,re
from pathlib import Path
from urllib.parse import urlparse
import requests
ROOT=Path(__file__).resolve().parents[2]
def sanitized(value):
    if isinstance(value,dict):return {k:('[redacted]' if re.search(r'api.?key|authorization|bearer|secret|access.?token|refresh.?token',k,re.I) else sanitized(v)) for k,v in value.items()}
    if isinstance(value,list):return [sanitized(v) for v in value]
    return value

def main():
    ap=argparse.ArgumentParser();ap.add_argument('--out',type=Path,required=True);ap.add_argument('--pilot-root',type=Path);a=ap.parse_args();config={}
    file=ROOT/'apps/api/.env'
    if file.exists():
        for line in file.read_text().splitlines():
            if line.strip() and not line.lstrip().startswith('#') and '=' in line:
                k,v=line.split('=',1);config[k.strip()]=v.strip().strip('\"\'')
    base=config.get('COARENA_BASE_URL','https://coarena.ai/api/v1').rstrip('/')
    if urlparse(base).scheme!='https' or urlparse(base).netloc!='coarena.ai':raise ValueError('Unexpected configured metadata host')
    headers={};key=config.get('COARENA_API_KEY')
    if key:headers['Authorization']='Bearer '+key
    result={'provider':'Coarena','configuredModel':config.get('COARENA_MODEL'),'inferenceRequests':0,'metadata':{}}
    for route in ['models','limits']:
        try:
            r=requests.get(base+'/'+route,headers=headers if route=='limits' else {},timeout=30)
            data=r.json() if r.headers.get('content-type','').startswith('application/json') else {'content_type':r.headers.get('content-type')}
            result['metadata'][route]={'http_status':r.status_code,'data':sanitized(data)}
        except requests.RequestException as e:result['metadata'][route]={'error_type':type(e).__name__}
    if a.pilot_root:
        accounting=[]
        for folder in [a.pilot_root/'api-responses',a.pilot_root/'reviewed-generation/api-responses']:
            for file in sorted(folder.glob('*.json')):
                response_id=json.loads(file.read_text()).get('id','')
                assert re.fullmatch(r'[A-Za-z0-9_.:-]+',response_id)
                r=requests.get(base+'/requests/'+response_id,headers=headers,timeout=30)
                fields={}
                def numeric_fields(obj,path=''):
                    if isinstance(obj,dict):
                        for k,v in obj.items():
                            name=path+'.'+k if path else k
                            if isinstance(v,(int,float,bool)) and re.search(r'cost|usd|duration|latency|tokens|elapsed',name,re.I):fields[name]=v
                            elif isinstance(v,dict):numeric_fields(v,name)
                if r.ok:numeric_fields(r.json())
                accounting.append({'response_id':response_id,'phase':'corrected' if 'reviewed-generation' in str(folder) else 'initial_prompt_probe','http_status':r.status_code,'usage_fields':fields})
        result['pilot_accounting']=accounting
    a.out.parent.mkdir(parents=True,exist_ok=True);a.out.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n')
    print(json.dumps({'provider':'Coarena','configuredModel':result['configuredModel'],'inferenceRequests':0,'metadataResults':{k:{field:v for field,v in value.items() if field!='data'} for k,value in result['metadata'].items()}},indent=2))
if __name__=='__main__':main()
