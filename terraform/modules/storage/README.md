# Object Storage

Only current processed objects transition to COLD at age 30 days. Expiration is measured from creation. The dev example uses 60 days and prod uses 90. Existing dev configurations with 14 days must get an approved retention value above 30 before planning. The module rejects earlier expiration. Raw uploads and noncurrent versions keep their existing policies.

Creates private buckets for raw and processed data, distinct customer-managed KMS keys and lifecycle settings. Prod enables versioning and retains expired versions for a bounded period. Anonymous reads, listing and configuration reads are disabled. The module accepts explicitly approved HTTPS origins only for raw-bucket PUTs. The default flow requires no browser CORS policy.

The upload signer receives scoped raw-bucket and key permissions. The receipt identity conditionally gets read and decrypt on raw, and upload and encrypt on processed. Use short-lived per-object signed URLs issued by an authenticated broker. See the [signed upload handoff](../../../docs/cloud-coordination.md#backend--serverless-handoff).
