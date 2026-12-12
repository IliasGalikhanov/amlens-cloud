# Dev

The example uses an AMLens dev folder and the `dev/terraform.tfstate` key. Two zones have public and private subnets. One zone runs a private single-master cluster, one fixed worker and one private PostgreSQL host. The example worker has 2 vCPU, 4 GiB RAM and a 32 GiB boot disk. PostgreSQL uses a 10 GiB SSD and retains daily backups for seven days. The receipt buckets expire raw and processed objects after 7 and 14 days.

Set `trusted_admin_cidrs` to the private source ranges the Kubernetes API will see. The [runner handoff](../../../docs/cloud-coordination.md#private-ci-connectivity) describes private connectivity and access checks. Keep real workspaces restricted to authorized users. An edge configuration is optional and uses TLS when enabled. Use synthetic data for the defense. Leave `receipts` unset until the integration contract, artifact and all [required VPC subnet zones](../../modules/receipts/README.md#vpc-prerequisites) have been verified.

See the [root guide](../../README.md) and [defense runbook](../../../docs/cloud-defense-runbook.md) for exact initialization and planning commands.
