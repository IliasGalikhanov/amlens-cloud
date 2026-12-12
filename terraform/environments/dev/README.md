# Dev

The example uses an AMLens dev folder and the `dev/terraform.tfstate` key. Two zones have public and private subnets. One zone runs a private single-master cluster, one fixed worker and one private PostgreSQL host. The example worker has 2 vCPU, 4 GiB RAM and a 32 GiB boot disk. PostgreSQL uses a 10 GiB SSD and retains daily backups for seven days. The receipt buckets expire raw and processed objects after 7 and 14 days.

Set `trusted_admin_cidrs` to the actual private VPN or runner source ranges before cluster access. Keep real workspaces restricted to authorized users. An edge configuration is optional and uses TLS when enabled. Use synthetic data for the defense. Before setting `receipts`, prepare the function package, transactions HTTPS ingress, shared JWT secret and dead-letter queue. Add any missing Cloud Functions zones to the VPC configuration. See the [receipts module](../../modules/receipts/README.md).

See the [root guide](../../README.md) and [defense runbook](../../../docs/cloud-defense-runbook.md) for exact initialization and planning commands.
