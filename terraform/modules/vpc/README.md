# VPC

Creates one VPC, a separate edge and workload subnet per zone, a managed shared NAT gateway and the private route table. Choose disjoint workload, edge, Pod, Service and trusted network CIDRs. Kubernetes control plane and node platform traffic use a cluster-only shared group. A separate API group admits configured administrator CIDRs. The ALB can reach the shared ingress NodePort. Database client paths are limited to TCP 6432.

The optional Cloud Functions database rule admits only the Yandex serverless service range on the PostgreSQL port. Yandex attaches the function to a VPC rather than a customer security group. Use [network controls](../../../docs/cloud-architecture.md#network-and-trust-boundaries) and restrict who can attach a function to this VPC. Rules for worker and database security groups use dedicated rule resources.
