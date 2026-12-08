# IAM

Creates separate service accounts for the Kubernetes control plane, workers, CI, Gwin target reconciliation, receipt runtime, trigger and signed-upload service. The deployer identity is supplied to bootstrap separately. Use the registry, key, bucket and Lockbox bindings in the corresponding modules for data access. The roles and credential delivery are listed in the [IAM matrix](../../../docs/iam-matrix.md).
