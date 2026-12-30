# Architecture

[Development](development.md) · [API guide](api.md) · [Security](../SECURITY.md)

CampusTalk runs a React client and one Express application. The client
presents evidence and decisions. The server owns authentication, school
membership, model calls, task state and approval checks.

```mermaid
flowchart LR
    Web[React workspace] -->|REST and SSE| API[Express API]
    API --> DB[(MySQL)]
    API --> Tasks[Task runtime]
    Tasks --> Model[Selected model provider]
    Tasks --> Tools[Registered tools]
    Tools --> Spaces[Information spaces]
    Spaces --> DB
    Tools -->|Scoped queries| School[MSH and MC]
    API -->|User decision| Approval[Approval checks]
    Approval -->|Publish or grade| MSH[MES-Homework]
```

## Where to make a change

| Concern | Start here | Verify against |
| --- | --- | --- |
| Session and school access | [API routes](../apps/api/src/http), [membership](../apps/api/src/school.ts) | [School UI](../apps/web/src/School.tsx), [API tests](../apps/api/tests/gateway.test.ts) |
| Message and event handling | [Task runtime](../apps/api/src/runtime.ts), [event stream](../apps/api/src/events.ts) | [Browser API](../apps/web/src/api.ts), [task UI](../apps/web/src/Task.tsx) |
| Model capabilities and tools | [Providers](../apps/api/src/provider.ts), [tool registry](../apps/api/src/tools.ts) | [Model settings](../apps/web/src/Providers.tsx), [contract tests](../apps/api/tests/contracts.test.ts) |
| Records and evidence | [Space rules](../apps/api/src/space.ts), [transactions](../apps/api/src/intelligence.ts) | [Views](../apps/web/src/Views.tsx), [browser tests](../apps/web/e2e) |
| School actions | [Adapters](../apps/api/src/campus.ts), [approval](../apps/api/src/approval.ts), [grading](../apps/api/src/grading.ts) | [Workbenches](../apps/api/src/workbench.ts), [identity bridge](../apps/api/src/managed/bridge.ts) |

## From a message to a decision

1. The server validates the session, model selection and file ownership.
   A transaction records the message and task. A repeated message ID with the
   same payload in the same scope resolves to the original task.
2. The runtime sends selected context to the configured model. A proposed
   tool call must match a registered tool and the user's permissions.
   Business queries also require a verified upstream mapping.
3. The browser follows task events over Server-Sent Events (SSE). The
   [content filter](../apps/api/src/public-content.ts) also applies to replay.
   Render structured results with local components. Treat text as data.
4. Publishing or submitting work for grading requires a user decision bound
   to a specific operation. Before writing, the server rechecks the source.
   If the result is uncertain, check MSH before any further action.

## Storage and recovery

The [Prisma schema](../apps/api/prisma/schema.prisma) stores account and
identity records separately from user-owned documents. Each space contains
schemas, records and views. A revision check protects against stale edits.
A task or space ID and sequence number identify each stored event.

Run a single API instance. Active cancellation and rate limits depend on
process-local state. A restart marks queued, running or cancelling tasks as
interrupted. It does not replay uncertain writes. Large spaces are read as
whole documents, and some lists are paginated in memory. Plan shared leases,
rate limiting and data access changes before scaling out.

## Contract changes

Update [Zod definitions](../packages/contracts/src/index.ts) and
[the generator](../apps/api/src/contract.ts) alongside the routes. Regenerate
[OpenAPI](../packages/contracts/openapi.yaml) with `pnpm contract`. Update
[client validation](../apps/web/src/protocol.ts), the [mock](../apps/web/mock/server.ts)
and tests together. The [original proposal](https://github.com/turtlelnc/CampusTalk/blob/2341e42799fda50338bb1143ec4701675e49299c47bc538a26b6496802418a71/API-Documentation.md)
is preserved in Git history for design context.
