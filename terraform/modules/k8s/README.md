# Managed Kubernetes and registry

Creates a private Managed Kubernetes cluster and separate node groups by zone. Each zone uses either a fixed size or autoscaling. Workers use private IPv4, Calico network policy and native registry image-pull credentials. Release channel, version, sizing and maintenance policies are configurable. CI pushes to the matching Container Registry and reaches the private Kubernetes endpoint from an approved network. Bind CI to the intended namespace after infrastructure deployment.

Outputs include cluster ID, name, private endpoint, node group IDs, registry ID and registry address. See the [DevOps handoff](../../../docs/cloud-coordination.md#devops--sre-handoff).
