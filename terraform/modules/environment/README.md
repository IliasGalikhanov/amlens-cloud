# Environment composition

Connects VPC, IAM, Kubernetes, PostgreSQL, storage and optional edge and receipt modules. The roots supply the cloud-specific folder, capacity and subnet placement. The placement checks require one master in dev or three masters across distinct zones in production. Production also requires three worker zones, two database zones and two ALB zones. Provide a subnet pair for every selected service zone. Outputs supply private network details, workload identities, registry, Kubernetes API, PostgreSQL, bucket names and optional edge/receipt IDs.

VPC-attached receipts check `zones` against the [Russia-region prerequisites](../receipts/README.md#vpc-prerequisites) and wait for the private Kubernetes control plane. Receipts using a public HTTPS callback use Cloud Functions' managed outbound NAT.
