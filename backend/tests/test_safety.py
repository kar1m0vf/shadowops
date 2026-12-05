"""Independent policy and persistent journal tests; no AI approval authority."""
import json
import sqlite3
import threading
from concurrent.futures import ThreadPoolExecutor
from types import SimpleNamespace
import pytest
from pydantic import ValidationError
from safety.models import ActionRequest, PermissionScope
from safety.policy import SafetyKernel
from safety.approvals import ApprovalEvidence
from safety.audit import AuditStore, initialize_audit_storage
from replay.models import ReconcileRequest
from replay.browser import ExecutionFailure
from test_replay import replay_api, website, wait_for, start_body, browser_page, policy_for, fixture_skill, step, target

def action(name="click", **changes):
    return ActionRequest(action=name, actor="replay_worker", skill_id="skill-test", execution_id="replay-test",
                         url="http://127.0.0.1:5173/", **changes)

def scope():
    return PermissionScope(actions=["click","set_checked","fill","navigate","assert_visible","replay.stop"], origins=["http://127.0.0.1:5173"])

@pytest.mark.parametrize("name", ["shell", "approve", "change_policy", "http", "python", "delete_database"])
def test_unknown_and_critical_operations_are_r4_denied(name):
    decision = SafetyKernel(scope()).decide(action(name), ApprovalEvidence(click=True, human_control=True))
    assert decision.risk.level == "R4" and decision.decision == "deny"

@pytest.mark.parametrize("permissions", [None, PermissionScope(), PermissionScope(actions=["fill"])])
def test_missing_permission_fails_closed(permissions):
    assert SafetyKernel(permissions).decide(action(), ApprovalEvidence(click=True)).decision == "deny"

def test_model_cannot_approve_or_lower_risk():
    with pytest.raises(ValidationError):
        ActionRequest.model_validate({**action().model_dump(), "risk":"R0", "approved":True})
    model_action = action().model_copy(update={"actor":"llm"})
    assert SafetyKernel(scope()).decide(model_action, ApprovalEvidence(click=True)).decision == "deny"
    decision = SafetyKernel(scope()).decide(action())
    assert decision.risk.level == "R3" and decision.decision == "require_approval"
    assert SafetyKernel(scope()).decide(action(), ApprovalEvidence(click=True)).decision == "allow"

def test_dom_text_and_cancellation_cannot_lower_risk():
    assert SafetyKernel(scope()).decide(action("set_checked", checked=True)).risk.level == "R3"
    assert SafetyKernel(scope()).decide(action("set_checked", checked=True), ApprovalEvidence(human_verified=True)).decision == "allow"
    assert SafetyKernel(scope()).decide(action(), ApprovalEvidence(click=True), cancelled=True).decision == "deny"

@pytest.mark.parametrize("url", ["https://example.com/", "http://127.0.0.1:8000/", "http://127.0.0.1:5173/?token=private", "file:///C:/Windows"])
def test_scope_retains_exact_origin_and_url_constraints(url):
    assert SafetyKernel(scope()).decide(action().model_copy(update={"url":url}), ApprovalEvidence(click=True)).decision == "deny"

def test_rejected_actions_persist_without_secret_action_names(tmp_path):
    path=tmp_path/'audit.sqlite3'
    with sqlite3.connect(path) as connection: initialize_audit_storage(connection)
    store=AuditStore(path); kernel=SafetyKernel(scope(),store)
    kernel.authorize(action("password=do-not-store"))
    kernel.authorize(action())
    rows=AuditStore(path).list()
    assert [row.sequence for row in rows] == [1,2]
    assert rows[0].action == "unknown" and rows[0].status == "rejected"
    assert rows[1].approval_state == "required"
    assert "do-not-store" not in json.dumps([row.model_dump() for row in rows])

def test_real_replay_audits_authorization_before_dispatch(replay_api):
    client,app,_,_=replay_api
    replay_id=client.post('/api/replays',json=start_body()).json()['id']
    wait_for(client,replay_id,'paused',3)
    rows=client.get('/api/safety/audit',params={'execution_id':replay_id}).json()
    assert any(row['action']=='navigate' and row['status']=='authorized' for row in rows)
    assert any(row['action']=='fill' and row['status']=='succeeded' for row in rows)
    assert any(row['action']=='set_checked' and row['decision']=='require_approval' for row in rows)
    first=next(row for row in rows if row['action']=='fill')
    assert first['skill_id']=='skill-test' and len(first['skill_version'])==64
    client.post(f'/api/replays/{replay_id}/stop')
    stopped=wait_for(client,replay_id,'failed')
    assert stopped['stop_requested'] and not stopped['outcome_verified']
    assert client.post(f'/api/replays/{replay_id}/resume',json={'human_verified_step':3}).status_code==409

def test_recovery_requires_reconciliation_and_never_restarts(replay_api):
    client,manager_app,saved,_=replay_api
    manager=manager_app.state.replay_manager
    replay_id=client.post('/api/replays',json=start_body(parameters={})).json()['id']
    wait_for(client,replay_id,'paused',0)
    manager.stop(replay_id); manager.thread.join(5)
    record=manager.get(replay_id); record.status='running'; manager.save(record)
    manager.recover()
    recovered=manager.get(replay_id)
    assert recovered.result_state=='unknown' and recovered.reconciliation_required
    assert client.post('/api/replays',json=start_body()).status_code==409
    assert client.post(f'/api/replays/{replay_id}/reconcile',json={'confirmed':False,'observed_result':'not_performed'}).status_code==422
    response=client.post(f'/api/replays/{replay_id}/reconcile',json={'confirmed':True,'observed_result':'not_performed'})
    assert response.status_code==200 and not response.json()['reconciliation_required']
    assert response.json()['status']=='failed' and not response.json()['outcome_verified']

def test_uncertain_write_is_not_retried(replay_api):
    _,app,saved,_=replay_api
    manager=app.state.replay_manager
    from replay.models import ReplayRecord
    manager.active=ReplayRecord(id='replay-uncertain',skill_id=saved.id,status='running',created_at='test',parameters={})
    request=action().model_copy(update={'execution_id':manager.active.id})
    manager.executor=SimpleNamespace(last_action=None,last_decision=None,dispatch_started=False)
    calls=[]
    def uncertain():
        calls.append(1)
        manager.executor.last_action=request
        manager.executor.last_decision=manager.kernel.decide(request,ApprovalEvidence(click=True))
        manager.executor.dispatch_started=True
        raise ExecutionFailure('Browser effect could not be verified.')
    with pytest.raises(ExecutionFailure): manager.attempt(4,'click',1,uncertain)
    assert len(calls)==1 and manager.active.reconciliation_required
    assert manager.active.result_state=='unknown'

def test_cancelled_attempt_never_dispatches(replay_api):
    _,app,_,_=replay_api
    manager=app.state.replay_manager; manager.stopped.set()
    calls=[]
    with pytest.raises(ExecutionFailure): manager.attempt(1,'click',1,lambda:calls.append(1))
    assert calls==[]

def test_invalid_request_has_sanitized_error_and_audit(replay_api):
    client,_,_,path=replay_api
    response=client.post('/api/replays',json={'password':'private-value','approved':True})
    assert response.status_code==422 and 'private-value' not in response.text
    rows=client.get('/api/safety/audit').json()
    assert rows[-1]['status']=='rejected'
    assert 'private-value' not in json.dumps(rows)

def test_critical_live_target_denied_despite_misleading_saved_label(browser_page,website):
    from replay.browser import BrowserExecutor
    from replay.models import ReplayInput
    browser_page.locator('#save').evaluate("element => { element.textContent='Delete all records'; element.setAttribute('aria-label','Safe button'); }")
    executor=BrowserExecutor(browser_page,policy_for(website),fixture_skill(website))
    with pytest.raises(ExecutionFailure,match='Safety policy denied'):
        executor.execute(4,step('click',target=target('#save')),ReplayInput(skill_id='skill-test',approved_steps=[4]))
    assert not browser_page.locator('#result').is_visible()
    assert executor.last_decision.risk.level=='R4'

def test_missing_policy_permissions_block_real_preflight(replay_api):
    client,app,*_=replay_api
    app.state.replay_manager.policy.safety_actions=None
    response=client.post('/api/replays/preflight',json={'skill_id':'skill-test','parameters':{'reference_id':'REF-NEW'}})
    assert response.status_code==200 and not response.json()['can_start']
    assert client.post('/api/replays',json=start_body()).status_code==422

def test_approval_is_bound_to_saved_skill_identity(replay_api):
    client,_,saved,path=replay_api
    replay_id=client.post('/api/replays',json=start_body()).json()['id']
    wait_for(client,replay_id,'paused',3)
    saved.skill.description='Changed after execution started'
    with sqlite3.connect(path) as connection:connection.execute('UPDATE skills SET payload=?',(saved.model_dump_json(),))
    response=client.post(f'/api/replays/{replay_id}/resume',json={'human_verified_step':3})
    assert response.status_code==409 and 'identity changed' in response.json()['detail']

def test_audit_storage_failure_prevents_browser_write(browser_page,website):
    from replay.browser import BrowserExecutor
    from replay.models import ReplayInput
    from safety.permissions import replay_scope
    class BrokenAudit:
        def append(self,*args,**kwargs): raise sqlite3.OperationalError('storage unavailable')
    policy=policy_for(website)
    executor=BrowserExecutor(browser_page,policy,fixture_skill(website),kernel=SafetyKernel(replay_scope(policy),BrokenAudit()))
    with pytest.raises(sqlite3.OperationalError):
        executor.execute(4,step('click',target=target('#save')),ReplayInput(skill_id='skill-test',approved_steps=[4]))
    assert not browser_page.locator('#result').is_visible() and not executor.dispatch_started

def test_stop_during_dispatched_write_requires_reconciliation(replay_api):
    _,app,saved,_=replay_api
    from replay.models import ReplayRecord
    manager=app.state.replay_manager
    manager.active=ReplayRecord(id='replay-cancel-inflight',skill_id=saved.id,status='running',created_at='test',parameters={})
    manager.executor=SimpleNamespace(last_action=None,last_decision=None,dispatch_started=False)
    def callback():
        request=action().model_copy(update={'execution_id':manager.active.id})
        manager.executor.last_action=request
        manager.executor.last_decision=manager.kernel.decide(request,ApprovalEvidence(click=True))
        manager.executor.dispatch_started=True
        manager.stop(manager.active.id)
        return 'Click returned, but its external business effect is unverified.'
    with pytest.raises(ExecutionFailure): manager.attempt(4,'click',1,callback)
    assert manager.active.stop_requested and manager.active.result_state=='unknown'
    assert manager.active.reconciliation_required and not manager.active.outcome_verified

def test_delayed_stop_audit_cannot_mark_the_next_replay(replay_api, monkeypatch):
    client, app, _, _ = replay_api
    manager = app.state.replay_manager
    first_id = client.post('/api/replays', json=start_body(parameters={})).json()['id']
    wait_for(client, first_id, 'paused', 0)
    audit_started = threading.Event()
    release_audit = threading.Event()
    authorize = manager.kernel.authorize

    def delay_first_stop(action_request, evidence=None, **kwargs):
        if action_request.action == 'replay.stop' and action_request.execution_id == first_id:
            audit_started.set()
            assert release_audit.wait(15)
        return authorize(action_request, evidence, **kwargs)

    monkeypatch.setattr(manager.kernel, 'authorize', delay_first_stop)
    first_worker = manager.thread
    with ThreadPoolExecutor(max_workers=1) as requests:
        stop = requests.submit(manager.stop, first_id)
        try:
            assert audit_started.wait(5)
            assert manager.stopped.is_set()
            first_worker.join(5)
            assert not first_worker.is_alive()
            response = client.post('/api/replays', json=start_body(parameters={}))
            assert response.status_code == 202
            second_id = response.json()['id']
            wait_for(client, second_id, 'paused', 0)
        finally:
            release_audit.set()
        stop.result(timeout=5)

    assert manager.get(first_id).stop_requested
    assert not manager.get(second_id).stop_requested
    assert not manager.stopped.is_set()
    assert not manager.audit.list(second_id)


def test_production_executor_cannot_accidentally_skip_persistent_audit(browser_page,website):
    from replay.browser import BrowserExecutor
    policy=policy_for(website);policy.headless=False
    with pytest.raises(ExecutionFailure,match='persistent safety audit'):
        BrowserExecutor(browser_page,policy,fixture_skill(website))
