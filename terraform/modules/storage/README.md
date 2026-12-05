# Object Storage

Creates private buckets for raw and processed data, distinct customer-managed KMS keys and lifecycle settings. Prod enables versioning and retains expired versions for a bounded period. Anonymous reads, listing and configuration reads are disabled. The module accepts explicitly approved HTTPS origins only for raw-bucket PUTs. The default flow requires no browser CORS policy.

The upload signer receives scoped raw-bucket and key permissions. The receipt identity conditionally gets read and decrypt on raw, and upload and encrypt on processed. Use short-lived per-object signed URLs issued by an authenticated broker. See the [signed upload handoff](../../../docs/cloud-coordination.md#backend--serverless-handoff).
