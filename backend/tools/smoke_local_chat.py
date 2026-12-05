"""Opt-in real local inference smoke test; never part of the mocked test suite."""
import argparse
import json
from urllib.parse import urlsplit
import httpx

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--allow-real-inference',action='store_true',required=True)
    parser.add_argument('--base-url',default='http://127.0.0.1:8000')
    parser.add_argument('--skill-id')
    args=parser.parse_args()
    parsed=urlsplit(args.base_url)
    if parsed.hostname not in {'127.0.0.1','localhost','::1'} or parsed.scheme!='http' or parsed.username or parsed.query:
        parser.error('Smoke tests are restricted to local loopback HTTP.')
    with httpx.Client(base_url=args.base_url,timeout=145,trust_env=False) as client:
        status=client.get('/api/chat/status');status.raise_for_status();status=status.json()
        if status['ai']!='ready' or status['location']!='local':
            raise SystemExit('Real local model is not ready. No successful inference is claimed.')
        request={'message':'Explain the selected confirmed skill' if args.skill_id else 'Explain the Teach Record Compile Human Review Replay lifecycle',
                 'context':{'skill_id':args.skill_id} if args.skill_id else {}}
        response=client.post('/api/chat/messages',json=request);response.raise_for_status();body=response.json()
        expected='explain_skill' if args.skill_id else 'lifecycle'
        if body['intent']!=expected or body['inference']!='real_provider' or body['execution_claim']!='no_action_executed':
            raise SystemExit('Real inference returned an unexpected interpretation. Inspect the result; no successful smoke test is claimed.')
        if args.skill_id and body['facts'].get('skill',{}).get('id')!=args.skill_id:
            raise SystemExit('Selected workflow evidence did not match.')
        print(json.dumps({'real_inference_verified':True,'model':body['model'],'intent':body['intent'],
                          'skill_id':args.skill_id,'browser_actions_executed':False,'chat_persisted':False},indent=2))

if __name__=='__main__': main()
