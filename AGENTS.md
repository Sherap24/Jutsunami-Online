# Repository guidance

## Jutsunami Online orchestration

The main conversation is the user's single point of contact for the browser game in this repository.
The main orchestrator owns product direction, the plan, integration and the final answer.
Read [NEXT_SESSION.md](docs/NEXT_SESSION.md) for current state.

For substantial work, delegate relevant parts to specialist subagents. Reuse a matching
thread when available and give it the current decision, scope, acceptance criteria and file ownership.
Use the project profiles below, or pass their instructions directly when the client supports only general agents.

| Specialist | Responsibility |
|---|---|
| [vision](.codex/agents/vision.toml) | Camera, gestures, detection reliability and performance |
| [duel](.codex/agents/duel.toml) | Game design, 1v1 networking, combat, joke timing and effects |
| [qa](.codex/agents/qa.toml) | Independent checks, mobile layouts and regression review |

- Handle simple questions directly. For cross-cutting changes, gather independent findings in parallel.
- Keep one writer at a time in this checkout. The orchestrator may assign a bounded implementation to a specialist, then review the diff before integrating. Keep shared protocol and release decisions with the orchestrator.
- Ask QA to verify risky changes independently. Coordinate builds and test servers so one check cannot invalidate another.
- Collect replies, resolve disagreements against the code and tests, and give the user one consolidated update. Never require the user to relay messages between agents.
- Keep durable decisions and unfinished work in the project handoff. Treat agent threads as on-demand resources. Do not start ongoing jobs for coordination.

## Game safeguards

- Run commands from the root. Use Node 24, npm ci, npm test and npm run e2e. Run npm run build:site separately for the Worker. See [the handoff](docs/NEXT_SESSION.md).
- Never upload or commit frames, raw landmarks, camera recordings, private seat tokens, credentials, downloaded models, or generated build files.
- Keep temporal gates, unknown outcomes, and cooldowns separate from landmark evidence. Preserve both the wrist fallback and one-handed option. Synthetic traces cannot establish webcam accuracy.
- Keep damage, turn order and deadlines server-authoritative. Test both the WebSocket and HTTP room paths when rules change.
- Use original characters and effects. Preserve mute, reduced motion and visible feedback.
- Record verified milestones in docs/SPRINT_PROGRESS.md and keep docs/NEXT_SESSION.md current. Keep the original desktop repository and the live Sites deployment separate from GitHub development.
