# Prod

The prod root uses a separate folder and `prod/terraform.tfstate` key. Confirm capacity for three distinct supported master and worker zones. The example selects one 4 vCPU, 8 GiB worker per zone as the autoscaler floor, with a maximum of three per zone. Two private PostgreSQL hosts in different zones use automatic failover, 50 GiB SSDs, daily backups and 28-day retention. The database and KMS keys have deletion protection. Buckets have versioning with separate current and noncurrent retention. ALB spans two zones when configured, with optional public DNS and TLS.

Deploy with dedicated private administrative CIDRs. Use the production ingress approval to verify application access controls, data tenancy and synthetic/public exposure policy. Kubernetes topology does not make the current SQLite app highly available. The PostgreSQL failover demonstration requires a backend that can reconnect safely and an agreed migration plan.

See the [rollout dependencies](../../../docs/cloud-coordination.md), [network policy](../../../docs/cloud-architecture.md) and [defense runbook](../../../docs/cloud-defense-runbook.md).
