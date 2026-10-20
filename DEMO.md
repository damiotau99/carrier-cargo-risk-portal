# Local demo

The portal uses fictional records only. Local writes go to a persistent Wrangler D1 database in `.wrangler/state`.

## Start

```sh
bun install
bun dev
```

The `predev` script applies additive D1 migrations locally before Vite starts. Re-running it preserves existing local records. Use the role selector to preview three workspaces:

- **Spediteur** creates and edits requests, reviews the carrier/cargo data, and responds to information requests.
- **Approver** sees the pending approval queue and can request details, approve, or reject. Decisions are recorded in the D1 event log.
- **Admin** sees the demo team, changes fictional role assignments for the current browser session, and reviews settings and the audit log. This is a visual simulation, not account provisioning or authentication.

The role switch is enabled only when the Worker runs with `HF_ENV=dev`, `APP_ENV=demo`, `LOCAL_DEMO_WRITES=true`, and D1. R2 is also required for document uploads and downloads. API permissions are enforced server-side: Spediteur submits and uploads; all three demo roles can change ABONA and carrier category; only Admin / Manager sets process status and Manager Approval; only Approver can decide. Approval is rejected until Manager Approval is checked. The production deploy does not use the demo variables and rejects demo writes and downloads.

Carrier, VAT, ABONA, LAF, sanctions, and insurance checks are not connected. ABONA/LAF statuses are manual demo entries. Selected documents are uploaded to the private demo D1 document table and linked to the request. The bucket is not publicly exposed; Approver and Admin / Manager download files through a server function. Keep uploads fictional; production file access is disabled. Do not enter real business or personal data.
