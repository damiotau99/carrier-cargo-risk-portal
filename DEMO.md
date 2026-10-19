# Local demo

The portal uses fictional records only. Local writes go to a persistent Wrangler D1 database in `.wrangler/state`.

## Start

```sh
bun install
bun dev
```

The `predev` script applies additive D1 migrations locally before Vite starts. Re-running it preserves existing local records. In the portal, switch between **Spediteur** (create or update a request) and **Approver** (request missing details, approve, or reject). Approval actions are recorded in the D1 event log.

The local role switch and write API are enabled only when the Worker runs with `HF_ENV=dev`, `LOCAL_DEMO_WRITES=true`, and a D1 binding. The deploy pipeline does not use the local Wrangler variables. Without an authenticated production identity, the server returns fictional read-only demo records and rejects all writes.

Carrier, VAT, ABONA, LAF, sanctions, and insurance checks are not connected. ABONA/LAF statuses are manual demo entries. Selected document names are stored with the request; file contents are not uploaded.
