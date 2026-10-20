# Local demo

The portal uses fictional records only. Requests and action history are stored persistently in D1.

## Start

```sh
bun install
bun dev
```

The `predev` script applies additive D1 migrations locally before Vite starts. Re-running it preserves existing local records. Use the role selector to preview three workspaces:

- **Spediteur** creates and edits requests, reviews the carrier/cargo data, and responds to information requests.
- **Approver** sees the pending approval queue and can request details, approve, or reject. Decisions are recorded in the D1 event log.
- **Admin** sees the demo team, changes fictional role assignments for the current browser session, and reviews settings and the audit log. This is a visual simulation, not account provisioning or authentication.

The role switch is enabled only when the Worker runs with `HF_ENV=dev`, `APP_ENV=demo`, `LOCAL_DEMO_WRITES=true`, and D1. API permissions are enforced server-side: Spediteur submits and uploads; all three demo roles can change ABONA and carrier category; only Admin / Manager sets process status and Manager Approval; only Approver can decide. Approval is rejected until Manager Approval is checked. The production deploy does not use the demo variables and rejects demo writes and downloads.

Spediteur can upload fictional PDF, PNG, JPG, DOC, or DOCX documents up to 1 MB each. The file bytes and metadata are stored in an additive, private D1 table; there is no public file URL. Approver and Admin / Manager can download files through an authorized server function. ABONA, LAF, VAT, sanctions, and insurance checks are not connected; those statuses are recorded manually. Risk explanations use demo rules. Keep uploads fictional and do not enter real business or personal data.
