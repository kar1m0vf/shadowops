"""Opt-in real AI -> stop proposal -> independent UI stop, in an isolated DB copy.

Builds the existing live frontend into TEMP and serves it on an ephemeral loopback
port with the real FastAPI app. Never modifies the source DB or launches a bank
workflow: the replay deliberately pauses at missing parameters, before Chromium.
"""
import argparse
import json
import os
from pathlib import Path
import socket
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time

BACKEND=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(BACKEND))
import httpx
import uvicorn
from fastapi.staticfiles import StaticFiles
from playwright.sync_api import sync_playwright
from main import create_app

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--allow-real-inference',action='store_true',required=True)
    args=parser.parse_args()
    private=Path(tempfile.mkdtemp(prefix='shadowops-isolated-stop-'))
    source=sqlite3.connect(f'file:{(BACKEND/"data/events.sqlite3").as_posix()}?mode=ro',uri=True)
    isolated=private/'isolated.sqlite3'
    with sqlite3.connect(isolated) as target: source.backup(target)
    source.close()
    web=BACKEND.parent/'web'
    subprocess.run(['node',str(web/'node_modules/vite/bin/vite.js'),'build','--outDir',str(private/'live')],
                   cwd=web,check=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=120)
    app=create_app(isolated)
    app.mount('/',StaticFiles(directory=private/'live',html=True))
    listener=socket.socket();listener.bind(('127.0.0.1',0))
    site=f'http://127.0.0.1:{listener.getsockname()[1]}'
    server=uvicorn.Server(uvicorn.Config(app,log_level='error'))
    thread=threading.Thread(target=server.run,kwargs={'sockets':[listener]},daemon=True);thread.start()
    deadline=time.monotonic()+15
    while not server.started and time.monotonic()<deadline:time.sleep(.05)
    if not server.started:raise SystemExit('Isolated test server did not start.')
    replay_id=None
    try:
        with httpx.Client(base_url=site,timeout=10,trust_env=False) as client:
            status=client.get('/api/chat/status').json()
            assert status['ai']=='ready' and status['location']=='local','Real local model is not available.'
            catalog=client.get('/api/chat/context').json()
            skill=next((item for item in catalog['skills'] if client.get('/api/skills/'+item['id']).json()['skill']['variables']),None)
            assert skill,'An actual confirmed skill with required human variables is needed.'
            response=client.post('/api/replays',json={'skill_id':skill['id'],'parameters':{},'approved':True})
            assert response.status_code==202,response.text
            replay_id=response.json()['id']
            deadline=time.monotonic()+10
            while time.monotonic()<deadline:
                state=client.get('/api/replays/'+replay_id).json()
                if state['status']=='paused' and state['current_step']==0:break
                time.sleep(.05)
            assert state['status']=='paused' and state['current_step']==0
            with sync_playwright() as p:
                browser=p.chromium.launch(headless=True);page=browser.new_page(viewport={'width':1440,'height':1000})
                page.set_default_timeout(15000)
                page.goto(site);page.get_by_text('Backend connected',exact=True).wait_for()
                page.get_by_label('Selected replay').select_option(replay_id)
                page.get_by_role('button',name='Stop selected replay',exact=True).wait_for()
                page.get_by_label('Message to configured AI').fill('Request stopping the selected active replay')
                with page.expect_response(lambda response:response.url.endswith('/api/chat/messages'),timeout=145000) as ai:
                    page.get_by_role('button',name='Send to AI',exact=True).click()
                ai=ai.value;assert ai.status==200,ai.text()
                ai_result=ai.json()
                assert ai_result['intent']=='request_stop' and ai_result['control']=='stop_proposal'
                assert client.get('/api/replays/'+replay_id).json()['status']=='paused','AI must not stop autonomously.'
                page.screenshot(path=str(private/'stop-proposal.png'),full_page=True)
                page.get_by_role('button',name='Stop selected replay',exact=True).click()
                page.get_by_text('stopped',exact=True).first.wait_for()
                final=client.get('/api/replays/'+replay_id).json()
                assert final['status']=='failed' and final['stop_requested'] and not final['outcome_verified']
                assert final['browser_started'] is False
                audit=client.get('/api/safety/audit',params={'execution_id':replay_id}).json()
                assert any(item['action']=='replay.stop' and item['decision']=='allow' and item['approval_state']=='satisfied' for item in audit)
                assert not any(item['action'] in {'navigate','click','fill','set_checked'} and item['status']=='authorized' for item in audit)
                page.screenshot(path=str(private/'stopped.png'),full_page=True);browser.close()
            report={'passed':6,'real_inference':True,'model':ai_result['model'],'isolated_db':str(isolated),
                    'replay_id':replay_id,'final_status':final['status'],'stop_requested':True,'outcome_verified':False,
                    'browser_workflow_launched':False,'source_database_modified':False,'screenshots':str(private)}
            (private/'results.json').write_text(json.dumps(report,indent=2),encoding='utf8')
            print(json.dumps(report,indent=2))
    finally:
        if replay_id:
            try: app.state.replay_manager.stop(replay_id)
            except ValueError:pass
        server.should_exit=True;thread.join(10);listener.close()

if __name__=='__main__':main()
