# AMLens Cloud on Yandex Cloud

This directory contains three Terraform roots. [Bootstrap](bootstrap/README.md) manages a versioned, encrypted state bucket and deployer IAM grants. [Dev](environments/dev/README.md) and [prod](environments/prod/README.md) compose the same modules with independent state keys and dedicated folders.

| Module | Resources and interface |
|---|---|
| [environment](modules/environment/README.md) | Shared composition and availability-zone checks |
| [vpc](modules/vpc/README.md) | Public and private subnets, private NAT routes, security groups |
| [iam](modules/iam/README.md) | Separate component identities and environment IAM |
| [k8s](modules/k8s/README.md) | Private control plane and workers, Container Registry |
| [db](modules/db/README.md) | Private PostgreSQL, backup schedule, database and owner |
| [storage](modules/storage/README.md) | Private receipt buckets, KMS, retention and scoped access |
| [edge](modules/edge/README.md) | ALB, TLS, DNS and Gwin target group |
| [receipts](modules/receipts/README.md) | Package-driven function, Lockbox reference and object trigger |

## Prerequisites

- Terraform 1.11 or later in the 1.x series. This configuration targets Yandex provider 0.253.x. A checked-in lock file selects the tested release.
- Yandex Cloud CLI and an existing cloud with dedicated state, dev and prod folders. Obtain an approved bootstrap operator and Terraform service account, scoped state credentials, and a network route into the private cluster API from the CI runner and administrator network.
- Confirm actual service placement, preset availability and quotas in the intended folder. The example AZs express topology and must be checked against regional service advisories. [Yandex zone guidance](https://yandex.cloud/en/docs/overview/concepts/zone-migration) · [Current service recommendations](https://yandex.cloud/en/recommendations)
- Register globally available bucket names. Supply real names and IDs using ignored local `terraform.tfvars` and `backend.hcl`. Supply credentials from an approved secret store in process environment variables.

The provider can use a short-lived `YC_TOKEN` or the path to an authorized key through `YC_SERVICE_ACCOUNT_KEY_FILE`. The S3 backend uses `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` and, for temporary S3 credentials, `AWS_SESSION_TOKEN`. Use the documented provider environment method consistently so a personal token does not override a deployment identity. [Yandex provider authentication](https://registry.terraform.io/providers/yandex-cloud/yandex/0.253.0/docs)

## Validate locally

Run from the repository root. This installs providers and checks configuration without configuring the remote backend.

```powershell
terraform fmt -check -recursive terraform
foreach ($root in @("terraform/bootstrap", "terraform/environments/dev", "terraform/environments/prod")) {
  terraform "-chdir=$root" init -backend=false -input=false
  if ($LASTEXITCODE -ne 0) { throw "Terraform init failed in $root" }
  terraform "-chdir=$root" validate
  if ($LASTEXITCODE -ne 0) { throw "Terraform validate failed in $root" }
}
```

Use the [defense runbook](../docs/cloud-defense-runbook.md) for remote initialization, safe planning and the approval workflow. See the [architecture](../docs/cloud-architecture.md), [IAM matrix](../docs/iam-matrix.md), [team handoff](../docs/cloud-coordination.md), [FinOps](../docs/finops.md) and [Billing Budget](../docs/budget-alert.md).
