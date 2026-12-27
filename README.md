# ShadowOps

[Open the public Vercel demo](https://shadowops-verified-demo.vercel.app/#interactive) · [Portfolio case study](https://kamilkerimov.com/work/shadowops/)

Local-first workflow automation from human browser demonstrations:
Teach → Record → AI Compile → Human Review → Controlled Replay.

Version 0.2 adds real local Agent Chat, an independent Safety Kernel, persistent
local decision auditing and explicit reconciliation for uncertain execution.
The model interprets requests; trusted services supply facts and independent
human controls authorize execution.

The public demo opens a ShadowBank operations desk with synthetic payments,
interactive dispute review and an AI chat for questions about the demo.
The chat runs a multilingual model on Vercel and answers from the demo data.
It uses no paid model API. Workflow
recording, compilation and Playwright replay use the local Control Center.

Ongoing development uses the default `main` branch.

- [Product foundation and verified results](docs/PRODUCT_FOUNDATION.md)
- [Windows startup, Agent Chat and real-model smoke tests](docs/LOCAL_AI_CHAT.md)
- [Safety architecture and honest security limits](docs/SAFETY_ARCHITECTURE.md)
- [Historical hackathon submission](docs/SUBMISSION.md)
