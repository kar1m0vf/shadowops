"""Read-only real Chromium + real configured AI smoke. No replay starts or writes.

Run with backend Python and PLAYWRIGHT_BROWSERS_PATH=0. Requires explicit
--allow-real-inference. Screenshots/results go to a private temporary directory.
"""
import argparse
import json
import tempfile
from pathlib import Path
import httpx
from playwright.sync_api import sync_playwright

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--allow-real-inference',action='store_true',required=True)
    parser.add_argument('--site',default='http://127.0.0.1:5174')
    parser.add_argument('--api',default='http://127.0.0.1:8000')
    parser.add_argument('--archive',default='http://127.0.0.1:5180')
    args=parser.parse_args()
    if any(not value.startswith('http://127.0.0.1:') for value in (args.site,args.api,args.archive)):
        parser.error('This smoke test only targets explicitly supplied IPv4 loopback services.')
    output=Path(tempfile.mkdtemp(prefix='shadowops-v02-ui-'))
    with httpx.Client(base_url=args.api,timeout=10,trust_env=False) as api:
        catalog=api.get('/api/chat/context');catalog.raise_for_status();catalog=catalog.json()
        if not catalog['skills'] or not catalog['recordings'] or not catalog['replays']:
            raise SystemExit('This read-only smoke needs existing real recording, confirmed skill and replay data.')
        skill=catalog['skills'][0]
        replay=next((item for item in catalog['replays'] if item['status']=='completed'),catalog['replays'][0])
        session=catalog['recordings'][0]
    checks=[];errors=[];mutations=[];archive_calls=[]
    with sync_playwright() as p:
        browser=p.chromium.launch(headless=True)
        page=browser.new_page(viewport={'width':1440,'height':1000})
        page.set_default_timeout(12000)
        page.on('pageerror',lambda error:errors.append(str(error)))
        page.on('console',lambda message:errors.append(message.text) if message.type=='error' else None)
        page.on('request',lambda request:mutations.append(request.url) if request.method=='POST' and '/api/replays' in request.url else None)
        page.goto(args.site)
        page.get_by_text('Backend connected',exact=True).wait_for()
        assert page.locator('h1').inner_text()=='Agent Chat'
        checks.extend(['local app identity and meaningful content','real backend connected','Agent Chat primary navigation'])
        page.get_by_label('Selected confirmed skill').select_option(skill['id'])
        page.get_by_role('heading',name=skill['name'],exact=True).wait_for()
        checks.append('actual confirmed workflow selected')
        page.get_by_label('Message to configured AI').fill('Explain the selected confirmed skill')
        with page.expect_response(lambda response:response.url.endswith('/api/chat/messages'),timeout=145000) as response:
            page.get_by_role('button',name='Send to AI',exact=True).click()
        response=response.value
        assert response.status==200,response.text()
        result=response.json()
        assert result['inference']=='real_provider' and result['intent']=='explain_skill'
        assert result['facts']['skill']['id']==skill['id'] and result['execution_claim']=='no_action_executed'
        page.get_by_role('heading',name='AI interpretation: explain skill',exact=True).wait_for()
        checks.extend(['real configured model request succeeded through rendered chat','workflow facts grounded in actual selected skill','proposal does not claim execution'])
        page.screenshot(path=str(output/'chat-desktop.png'))
        page.get_by_label('Selected replay').select_option(replay['id'])
        page.get_by_text('Outcome:',exact=False).filter(visible=True).first.wait_for()
        page.get_by_label('Message to configured AI').fill('What is the selected replay doing and why did it pause?')
        with page.expect_response(lambda response:response.url.endswith('/api/chat/messages'),timeout=145000) as state:
            page.get_by_role('button',name='Send to AI',exact=True).click()
        state=state.value
        assert state.status==200,state.text()
        assert state.json()['intent'] in {'replay_status','evidence'}
        assert state.json()['facts']['replay']['id']==replay['id']
        checks.append('real model selects actual execution status and evidence')
        page.get_by_role('button',name='Open replay, evidence and approval controls',exact=True).click()
        assert page.locator('h1').inner_text()=='Agent Activity'
        page.locator('.replay-timeline:visible li').first.wait_for()
        assert page.locator('.replay-timeline:visible').first.locator(':scope > li').count()>0
        page.get_by_role('heading',name='Independent safety audit',exact=True).wait_for()
        checks.extend(['chat links to existing replay controls','real execution timeline and safety audit display'])
        page.get_by_role('button',name='Agent Chat',exact=True).click()
        page.set_viewport_size({'width':390,'height':844})
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        page.screenshot(path=str(output/'chat-mobile.png'),full_page=True)
        page.screenshot(path=str(output/'chat-mobile-viewport.png'))
        checks.append('local chat mobile viewport without overflow')
        page.get_by_label('Selected recording').select_option(session['session_id'])
        page.get_by_role('button',name='Open selected recording',exact=True).click()
        page.get_by_role('heading',name='Recordings',exact=True).wait_for()
        page.get_by_text(session['session_id'],exact=False).filter(visible=True).first.wait_for()
        checks.append('chat links to the real recording viewer')
        assert not mutations,mutations
        checks.append('local read-only UI run did not start, approve or mutate a replay')
        archive=browser.new_page(viewport={'width':1440,'height':1000})
        archive.on('pageerror',lambda error:errors.append(str(error)))
        archive.on('console',lambda message:errors.append(message.text) if message.type=='error' else None)
        archive.on('request',lambda request:archive_calls.append(request.url) if '/api/' in request.url or ':8000' in request.url or ':11434' in request.url or '/health' in request.url else None)
        archive.goto(args.archive+'/#replay')
        archive.get_by_role('heading',name='Sam Rivera replay — verified final result',exact=True).wait_for()
        assert archive.locator('.replay-timeline li').count()==14
        assert archive.get_by_role('button',name='Agent Chat',exact=True).count()==0
        checks.extend(['historical DSP-1002 archive and all 14 attempts preserved','Agent Chat absent from archive build'])
        archive.get_by_role('button',name='Interactive Sandbox',exact=True).click()
        archive.get_by_role('button',name="Find Sam Rivera's transaction",exact=True).click()
        archive.get_by_role('heading',name='Found TXN-81002',exact=True).wait_for()
        checks.append('existing guided synthetic replay remains functional')
        archive.set_viewport_size({'width':390,'height':844})
        assert archive.evaluate('document.documentElement.scrollWidth<=innerWidth')
        archive.screenshot(path=str(output/'archive-mobile.png'),full_page=True)
        assert not archive_calls,archive_calls
        assert not errors,errors
        checks.extend(['archive mobile viewport preserved','archive made zero backend/model requests','zero browser runtime errors or framework overlays'])
        browser.close()
    report={'passed':len(checks),'checks':checks,'model':result['model'],'real_inference':True,'screenshots':str(output),
            'replay_mutations':mutations,'archive_backend_requests':archive_calls,'errors':errors}
    (output/'results.json').write_text(json.dumps(report,indent=2),encoding='utf8')
    print(json.dumps(report,indent=2))

if __name__=='__main__':main()
