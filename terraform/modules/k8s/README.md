# Managed Kubernetes and registry

Creates a private Managed Kubernetes cluster and separate node groups by zone. Each zone uses either a fixed size or autoscaling. Workers use private IPv4, Calico network policy and native registry image-pull credentials. Release channel, version, sizing and maintenance policies are configurable. CI can push to the matching Container Registry and has `k8s.cluster-api.editor` on this cluster. Deploy jobs reach the Kubernetes API from an approved private network.

Outputs include cluster ID, name, private endpoint, node group IDs, registry ID and registry address. See the [DevOps handoff](../../../docs/cloud-coordination.md#devops--sre-handoff).
