# Dev

The example uses an AMLens dev folder and the `dev/terraform.tfstate` key. Two zones have public and private subnets. One zone runs a private single-master cluster, two fixed workers for the HPA rehearsal, and one private PostgreSQL host. Each worker has 2 vCPU, 4 GiB RAM and a 32 GiB boot disk. PostgreSQL uses a 10 GiB SSD and retains daily backups for seven days. The receipt buckets expire raw and processed objects after 7 and 14 days. The managed PostgreSQL failover rehearsal needs a separate approved configuration with a second host.

Set `trusted_admin_cidrs` to the private source ranges the Kubernetes API will see. Keep real workspaces restricted to authorized users and use synthetic data for the defense. An edge configuration is optional and uses TLS when enabled. Enable receipts once the callback, package, Lockbox reference and DLQ are ready. For an internal callback, verify the required Functions subnet zones. [Private runner handoff](../../../docs/cloud-coordination.md#private-ci-connectivity) · [Receipt prerequisites](../../modules/receipts/README.md)

See the [root guide](../../README.md) and [defense runbook](../../../docs/cloud-defense-runbook.md) for exact initialization and planning commands.
