---
kind: phase
name: phase-03-videos
status: dirty
issue_count: 7
sources_mtime:
  docs/phases/phase-03-videos/context.md: "2026-12-14T20:44:23-03:00"
  docs/decisions/technical-decisions-phase-03-videos.md: "2026-12-14T20:43:25-03:00"
  docs/project-plan.md: "2026-12-14T20:29:06-03:00"
  docs/decisions/technical-decisions-phase-02-auth.md: "2026-12-14T20:29:12-03:00"
issues:
  - id: INC-1
    status: open
    summary: "The testing guide prescribes local filesystem storage in tests, while TD-02 decides S3-compatible storage"
  - id: AMB-1
    status: open
    summary: "Who can watch a video before Phase 04 introduces visibility"
  - id: AMB-2
    status: open
    summary: "Where the draft title comes from"
  - id: AMB-3
    status: open
    summary: "What happens to a valid video whose container has no duration"
  - id: MD-1
    status: open
    summary: "Automated tests and the running `video-worker` container would consume the same queue"
  - id: DG-1
    status: open
    summary: "There is no way to obtain the channel of the authenticated user"
  - id: ICC-1
    status: open
    summary: "The global limit of 10 requests per minute breaks upload and playback"
advisories: []
---

# phase-03-videos — Validation

## Findings

### Inconsistencies

- **INC-1** — The testing guide prescribes local filesystem storage in tests, while TD-02 decides S3-compatible storage. `testing-guide-nestjs-project/references/external-systems.md` ("Object Storage — Local Filesystem") conflicts with phase-03-videos/TD-02. Presigned URLs, multipart and range requests cannot be exercised on a local filesystem adapter.

### Ambiguities

- **AMB-1** — Who can watch a video before Phase 04 introduces visibility. Streaming and download need an access rule now, but public/unlisted visibility belongs to Phase 04.
- **AMB-2** — Where the draft title comes from. The draft is created when the upload starts, but title editing belongs to Phase 04. The column cannot be empty.
- **AMB-3** — What happens to a valid video whose container has no duration. Some recorders write WebM files without a duration in the header. TD-06 does not say if this is a failure.

### Missing Decisions

- **MD-1** — Automated tests and the running `video-worker` container would consume the same queue. Compose keeps the worker running (TD-05). Test jobs would be taken by it, and the suites would be non-deterministic.

### Dependency Gaps

- **DG-1** — There is no way to obtain the channel of the authenticated user. The JWT carries only `sub` and `email`; videos belong to a channel; `ChannelsService` only creates channels.

### Inherited Constraint Conflicts

- **ICC-1** — The global limit of 10 requests per minute breaks upload and playback. phase-02-auth/TD-08 registers `ThrottlerGuard` globally with 10 req/min. A 10 GiB upload needs at least 7 calls only for part URLs, plus polling, and a player requests the stream again on each seek.

### Unresolved Open Questions

_None._

### UI Coverage Gaps

_None._

## Resolved Issues

_No issues resolved yet._
