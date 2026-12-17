# Cloud coordination

## Existing integration contract

The Terraform ALB checks Caddy at `/healthz` on node port 30084. Caddy serves the console and routes API calls by prefix. Kubernetes checks each Go service at `/healthz` for liveness and `/readyz` for readiness.

[API contracts](../backend/docs/contracts.md) · [Compose](../deploy/docker/compose.yaml) · [Deployment workflow](../.github/workflows/deploy.yml)

## Backend & Serverless handoff

- Provision separate PostgreSQL users and schema grants for accounts, transactions and scoring in the shared `amlens` database. Use the managed host and port from the PostgreSQL output. Deliver connection strings through [the Kubernetes Secret](../deploy/k8s/secret.example.yaml).
- Configure the transactions service with the raw bucket and scoped upload signer credentials. For direct browser uploads, allow the console origin in bucket CORS. Verify an authenticated upload to `receipts/` with synthetic data.
- Supply the OCR ZIP, transactions HTTPS origin, shared JWT issuer, Lockbox secret ID/version/key and standard DLQ ARN. Verify archive creation, the result callback, duplicate delivery, retry exhaustion and ERROR logs. See the [receipt contract](../terraform/modules/receipts/README.md).

## DevOps & SRE handoff

After apply, read the following outputs from the selected environment. Keep keys and passwords in the designated secret stores.

| Consumer | Terraform output fields |
|---|---|
| GitHub Actions variables | `YC_FOLDER_ID` ← `kubernetes.folder_id`, `YC_REGISTRY_ID` ← `registry.id`, `K8S_CLUSTER_ID` ← `kubernetes.cluster_id` |
| GitHub Actions secret | Create an authorized key for `accounts.ci` and store the JSON directly in `YC_CI_SA_KEY_JSON`. |
| Monitoring | `kubernetes.folder_id`, `kubernetes.cluster_id`, `postgresql.cluster_id`, `edge.alb_id` (requires edge) |
| Function logs | `receipt_pipeline.function_id` (requires receipts) |

### Deployment checks

| Pipeline input | Terraform output or contract |
|---|---|
| Cluster | `terraform output -json kubernetes` provides ID, name, private endpoint, node group IDs and connection command. Run deploy jobs from an approved private executor. |
| Images | `terraform output -json registry` provides registry ID/address. CI pushes the three backend images and the frontend image to the environment registry with commit tags. |
| CI | `terraform output -json accounts` provides `ci` and `gwin` service account IDs. The CI identity has `k8s.viewer` for discovery, registry push rights, and `k8s.cluster-api.editor` on the environment's cluster. |
| ALB | `terraform output -json edge` provides ALB ID, domain, IP, Certificate Manager ID, target group ID and NodePort. Install Gwin in namespace `gwin` with Kubernetes service account `gwin` and workload identity. Configure only Service attachment to the Terraform target group. |
| Frontend Service | NodePort `30084` to Caddy TCP 8080. Set `gwin.yandex.cloud/attach.targetGroup.id` to `edge.target_group_id` on the `frontend` Service. Its manifest selects internal node IPs and preserves target group metadata. The single Terraform ALB checks `/healthz`. [Attachment steps](../deploy/README.md#bootstrap-and-attach-the-console) |
| Backend Services | `accounts-service`, `transactions-service` and `scoring-service` are private ClusterIP services on TCP 8080. Caddy forwards same-origin API requests. |
| Smoke test | Check the ALB health endpoint, console sign-in and one authenticated request per service. Verify HPA on two workers. PostgreSQL failover requires an additional host in dev. |

[Gwin Service attachment](https://yandex.cloud/en/docs/application-load-balancer/tools/gwin/gwin-alb-attachment) · [Gwin installation and authentication](https://yandex.cloud/en/docs/application-load-balancer/tools/gwin/quickstart)

### Private CI connectivity

Use a self-hosted deploy runner on a private Compute Cloud VM in the same VPC as the Kubernetes master. Give the runner outbound connectivity to the CI system, the Yandex APIs and Container Registry as needed. If an external runner remains responsible for builds, it can publish the image digest and dispatch the deployment job to the in-VPC runner. For a corporate runner with approved VPN or Cloud Interconnect, use a private in-VPC execution host reached over that link. The highly available master's internal IP is documented as available within its own VPC. [Private cluster connection](https://yandex.cloud/en/docs/managed-kubernetes/operations/connect/) · [HA master networking](https://yandex.cloud/en/docs/managed-kubernetes/concepts/) · [Private Cloud Interconnect](https://yandex.cloud/en/docs/interconnect/concepts/priv-con)

Set `trusted_admin_cidrs` to the deploy executor's fixed private `/32` or dedicated private runner subnet as seen by the master. The master's admin security group permits inbound TCP 443 and 6443 from those CIDRs. The executor's group needs outbound connectivity to the internal endpoint. Register the dedicated runner, set the GitHub Actions variable `DEPLOY_RUNNER` to its label, and use `K8S_ENDPOINT=internal`. The workflow authenticates with `YC_CI_SA_KEY_JSON`, the authorized CI key held in GitHub Actions Secrets. [Kubernetes API security groups](https://yandex.cloud/en/docs/managed-kubernetes/operations/connect/security-groups) · [Cluster IAM](https://yandex.cloud/en/docs/managed-kubernetes/operations/kubernetes-cluster/kubernetes-cluster-access)

On the chosen executor, using the CI identity and an isolated job kubeconfig, set `CLUSTER_ID` and `DEPLOY_NAMESPACE` and run:

```sh
yc managed-kubernetes cluster get-credentials --id "$CLUSTER_ID" --internal
kubectl --request-timeout=10s get deployments -n "$DEPLOY_NAMESPACE" -o name
kubectl --request-timeout=10s auth can-i patch deployments -n "$DEPLOY_NAMESPACE"
```

A successful deployment listing, even when empty, confirms the executor can reach and authenticate to the private API. Expect `yes` for the patch check when the job updates deployments. Give the infrastructure owner the selected executor and its private source CIDR so the matching security group rule can be reviewed.
