## Summary

Describe what changed and why.

## User-visible changes

List behavior changes, new settings, UI changes, or write "None".

## Verification

- [ ] `go test ./...`
- [ ] `cd frontend && npm run typecheck`
- [ ] `cd frontend && npm test -- --maxWorkers=2`
- [ ] `cd frontend && npm run test:e2e` (if UI or gateway behavior changed)
- [ ] Built and smoke-tested the native app (if desktop/backend behavior changed)

## Safety checklist

- [ ] No real user names, home directories, tokens, API keys, emails, or private paths were added.
- [ ] Test fixtures use temporary directories or `C:\Users\demo`-style fictional paths.
- [ ] No code moves, overwrites, or deletes a user's original files.
- [ ] MCP changes remain loopback-only and preserve token/command/environment privacy boundaries.
- [ ] Screenshots (if any) use fictional data and show only the application window.
- [ ] English and Chinese docs are updated together when applicable.

## Notes

Anything reviewers should know about trade-offs, follow-ups, or known limitations.
