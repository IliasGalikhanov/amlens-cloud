# Environment composition

Connects VPC, IAM, Kubernetes, PostgreSQL, storage and optional edge and receipt modules. The roots supply the cloud-specific folder, capacity and subnet placement. The placement checks require one master in dev or three masters across distinct zones in production. Production also requires three worker zones, two database zones and two ALB zones. Provide a subnet pair for every selected service zone. Outputs supply private network details, workload identities, registry, Kubernetes API, PostgreSQL, bucket names and optional edge/receipt IDs.

Enabling receipts checks `zones` against the [full Russia-region VPC prerequisites](../receipts/README.md#vpc-prerequisites) and orders the function after the private PostgreSQL cluster.
