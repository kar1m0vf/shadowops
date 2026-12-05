# Local Agent Chat

Agent Chat uses a real configured LLM for typed intent interpretation. It is
separate from Skill Compiler and from the public deterministic GuidedSandbox.
It is intentionally bounded: trusted services display actual backend facts;
arbitrary model-authored claims are not presented as execution evidence.

## API and contracts

All new endpoints require a loopback client/Host and same Origin when supplied.

| Endpoint | Purpose |
|---|---|
| `GET /api/chat/status` | Configuration and actual model-list connection check; no inference implied |
| `GET /api/chat/context` | Latest 50 actual recordings, confirmed skills and replays; works without AI |
| `POST /api/chat/messages` | One real inference request, strict intent validation, bounded backend service |
| `GET /api/safety/policy` | Local risk/action/origin policy; explicitly no identity-based auth |
| `GET /api/safety/audit` | Paginated append-oriented safety records |
| `POST /api/replays/{id}/reconcile` | Independent human reconciliation of an unknown result |

Existing compiler, event and replay endpoints are preserved. No chat endpoint
starts replay, approves steps, confirms a skill or verifies business success.
The existing `POST /api/replays/{id}/stop` remains the independent stop control.

Example message request:

```json
{
  "message": "Explain the selected confirmed skill",
  "context": {
    "skill_id": "skill-id-selected-from-the-real-context-list"
  }
}
```

`context` optionally contains `session_id`, `replay_id` and `preflight` (the existing
ReplayInput schema). Preflight needs an explicitly selected matching skill and
human-supplied parameters, with `approved_steps=[]`. Missing values are reported;
recorded examples/defaults are not substituted. Use Agent Activity for advanced
setup/step contexts and real execution approvals.

The model output schema has **only** `intent`. Supported enum values:
`capabilities`, `lifecycle`, `status`, `recordings`, `skills`, `explain_skill`,
`replay_status`, `evidence`, `preflight`, `propose_workflow`, `request_stop`,
`unsupported`. IDs and arguments are not model-generated. Extra fields, code,
approval/risk claims, invented tools and invalid JSON are rejected.

Responses identify `inference=real_provider`, actual configured `model`, selected
`intent`, trusted-service `summary`, `facts`, a fixed `control` enum, and
`execution_claim=no_action_executed`. In automated tests a clearly named test
provider exercises this protocol; those fixtures are not real inference evidence.

## Privacy, limits and failure states

ShadowOps does not persist conversations. The UI keeps at most 20 turns in memory
and offers Clear conversation. Only the current message and selection-presence
flags go to the provider, not raw recordings, skill contents, parameter values or
audit evidence. Previous turns are not model memory. Select context explicitly
for each question. Reloading the UI clears chat.

Known secret patterns are rejected before inference. This is best-effort, not
general DLP; do not enter credentials or sensitive material. Local Ollama keeps
inference on the computer. If an operator explicitly configures a remote
OpenAI-compatible provider, that provider receives the current message and may
have its own retention policy. The UI displays remote-provider location.

Chat accepts messages up to 2000 characters, HTTP requests up to 16 KB and
model output up to 8 KB. It handles one inference at a time and limits catalog
and result sizes. Local Ollama has a 120-second provider timeout to allow initial
model loading. Other providers have 60 seconds. The UI waits up to 140 seconds.
Provider status uses a separate 3-second model-list check.
There are no automatic inference retries. Missing credentials/model, connection
failure, timeout, invalid JSON, unsupported intent, denied policy and missing
context produce explicit errors/denials. No fallback AI or fabricated success
message exists. Read-only context/status/replay controls work without inference.

## Windows PowerShell startup

Open separate terminals. Check listeners first; do not duplicate running servers.

```powershell
Set-Location 'C:\Users\kar1m0vf\Desktop\shadowops-repo'
Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue |
    Where-Object LocalPort -in 5173,5174,8000,11434 |
    Select-Object LocalAddress,LocalPort,OwningProcess
```

Ollama, only if 11434 is free (the installed demo model is `qwen3-vl:4b`):

```powershell
$env:OLLAMA_HOST = '127.0.0.1:11434'
ollama serve
```

Backend, only if 8000 is free:

```powershell
Set-Location 'C:\Users\kar1m0vf\Desktop\shadowops-repo\backend'
# Reuse the existing .venv. For a new checkout only:
# py -3.11 -m venv .venv
# .\.venv\Scripts\python.exe -m pip install -r requirements.txt
# $env:PLAYWRIGHT_BROWSERS_PATH = '0'
# .\.venv\Scripts\python.exe -m playwright install chromium
$env:SHADOWOPS_ENV = 'development'
$env:SHADOWOPS_LLM_PROVIDER = 'ollama'
$env:SHADOWOPS_LLM_BASE_URL = 'http://127.0.0.1:11434/v1'
$env:SHADOWOPS_LLM_API_KEY = 'ollama'
$env:SHADOWOPS_LLM_MODEL = 'qwen3-vl:4b'
$env:PLAYWRIGHT_BROWSERS_PATH = '0'
.\.venv\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 8000
```

`ollama` is a compatibility placeholder, not a cloud secret. Names above are
configuration examples; no model name/key is hardcoded in the implementation.
Existing ignored `backend/.env` is supported; environment variables override it.
For a cloud provider set `SHADOWOPS_LLM_PROVIDER=openai`, its HTTPS base URL and
your chosen model/key locally. Never place credentials in frontend variables.
Use one Uvicorn worker and no reload while a replay is active.

Control Center, only if 5174 is free:

```powershell
Set-Location 'C:\Users\kar1m0vf\Desktop\shadowops-repo\web'
# For a new checkout only: npm ci
npm run dev
```

For actual local replay, start ShadowBank only if 5173 is free:

```powershell
Set-Location 'C:\Users\kar1m0vf\Desktop\shadowops-repo\sandbox'
npm run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

Expected backend: `Application startup complete`; Control Center:
`http://127.0.0.1:5174`; Swagger: `http://127.0.0.1:8000/docs`.

## Reproduce the live chat

1. Open `http://127.0.0.1:5174`. Agent Chat is primary navigation; verify Backend
   connected and the Model listed badge. The provider lists the configured model.
   Sending a message checks whether it can complete inference.
2. Select an actual confirmed skill. Ask **Explain the selected confirmed skill**.
   Inspect the actual skill, variables and evidence in Workspace context.
3. Select a real replay. Ask **What is the selected replay doing and why did it
   pause?** Inspect its saved status, pause reason and facts. A historical verified
   result is not a new execution.
4. Use **Open replay, evidence and approval controls** to reach the existing
   Agent Activity workflow. No approval is granted by chat.
5. For read-only preflight, explicitly enter variables, check Include these
   explicit parameters, and ask **Prepare a read-only preflight**. Advanced
   context selection remains in Agent Activity.
6. With an active selected replay, ask **Request stopping the selected replay**.
   The AI only proposes. Click **Stop selected replay** yourself to invoke the
   real manager. Stopped does not mean completed, undone, or successful. Inspect
   unknown results and reconcile independently when required.

Use the isolated stop smoke below to demonstrate cancellation without touching
the real working database or starting browser workflow steps.

## PowerShell inspection and opt-in real tests

```powershell
Set-Location 'C:\Users\kar1m0vf\Desktop\shadowops-repo'
Invoke-RestMethod 'http://127.0.0.1:8000/api/chat/status' | ConvertTo-Json
$context = Invoke-RestMethod 'http://127.0.0.1:8000/api/chat/context'
$context | ConvertTo-Json -Depth 6
$skillId = $context.skills[0].id
$env:PLAYWRIGHT_BROWSERS_PATH = '0'
.\backend\.venv\Scripts\python.exe backend/tools/smoke_local_chat.py --allow-real-inference --skill-id $skillId
.\backend\.venv\Scripts\python.exe backend/tools/smoke_chat_stop_ui.py --allow-real-inference
```

The first test must print `real_inference_verified: true` only after an actual
provider request and matching confirmed-skill retrieval. The second builds the
real live frontend into TEMP, copies SQLite read-only into TEMP, serves the real
app on an ephemeral loopback port and uses real Qwen. It starts an isolated replay
with missing human parameters, verifies the AI cannot stop it autonomously, then
clicks the real UI stop control. Expected final status: `failed`,
`stop_requested=true`, `outcome_verified=false`, browser workflow not launched.
Screenshots and the temporary test database are private; nothing is deployed.

Inspect any execution's actual evidence:

```powershell
$replayId = $context.replays[0].id
Invoke-RestMethod "http://127.0.0.1:8000/api/replays/$replayId" | ConvertTo-Json -Depth 12
Invoke-RestMethod "http://127.0.0.1:8000/api/safety/audit?execution_id=$replayId&after=0&limit=100" | ConvertTo-Json -Depth 8
```

Historical runs can correctly return an empty new audit trail; their old logs and
screenshots remain original. See [Safety Architecture](SAFETY_ARCHITECTURE.md) for
reconciliation, storage and local authorization limits.
