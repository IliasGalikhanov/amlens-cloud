# AMLens Cloud FinOps

**Rate snapshot** 5 December 2026. **Region** Russia, `ru-central1`. **Currency** RUB including VAT, using public on-demand rates. Use 720 hours and 30 days per model month. Rates come from the official price list. Budget in the billing account's actual currency and refresh the rates and quotas before approval. [Yandex price list](https://yandex.cloud/ru/price-list) · [Public RUB rate data](https://yandex.cloud/api/priceList/getPriceList?installationCode=ru&currency=RUB&lang=ru&withThresholds=true&all=true) · [Calculator](https://yandex.cloud/ru/prices)

## Usage assumptions

These are capacity and pricing scenarios for the integrated architecture. They assume an approved TLS edge and a receipt implementation, plus on-demand capacity available in the selected zones. Current AMLens supports one shared SQLite workspace. Traffic and worker counts are estimates, with no inference that the existing app supports this many concurrent users.

| Per-month input | 100 active users | 1,000 active users | 10,000 active users |
|---|---:|---:|---:|
| Environment | Dev, controlled pilot | Prod | Prod, scaled |
| App requests per user / total | 120 / 12,000 | 120 / 120,000 | 120 / 1,200,000 |
| Uploads per user / total | 4 / 400 | 4 / 4,000 | 4 / 40,000 |
| Raw input / result per receipt | 2 MiB / 0.25 MiB | 2 MiB / 0.25 MiB | 2 MiB / 0.25 MiB |
| Raw / result retention | 7 / 14 days | 30 / 90 days | 30 / 90 days |
| Raw + processed steady-state storage | 0.23 GiB | 10.74 GiB | 107.42 GiB |
| Vision one-page printed-text requests | 400 | 4,000 | 40,000 |
| Function invocations incl. 5% retry, at 256 MiB and 2 sec | 420 / 0.058 GiB-h | 4,200 / 0.583 GiB-h | 42,000 / 5.833 GiB-h |
| Internet egress from ALB / additional NAT egress | 5 / 5 GiB | 50 / 15 GiB | 500 / 40 GiB |
| Kubernetes masters (2 vCPU / 8 GiB each) | 1 | 3 | 3 |
| Average workers | 1 × 2 vCPU / 4 GiB | 3 × 4 vCPU / 8 GiB | 6 × 4 vCPU / 8 GiB |
| Worker boot disks | 32 GiB each | 64 GiB each | 64 GiB each |
| PostgreSQL | 1 × b2.medium, 10 GiB SSD | 2 × s3-c2-m8, 50 GiB SSD each | 2 × s3-c4-m16, 100 GiB SSD each |
| Backup retention / total backup stock / billed stock | 7 d / 8 GiB / 0 GiB | 28 d / 120 GiB / 20 GiB | 28 d / 250 GiB / 50 GiB |
| Average registry images | 2 GiB | 6 GiB | 12 GiB |
| Monium log ingestion | 1 GiB | 5 GiB | 40 GiB |
| Public DNS queries | 2,000 | 20,000 | 200,000 |

The model uses four ALB resource units at idle baseline, one reserved active public IPv4, one NAT gateway, one public DNS zone, one Lockbox secret version, two data KMS keys plus one shared state key, and 0.25 GiB of state versions. Assumes 40 state PUTs, 100 state GETs and 50 state KMS requests. Receipts use immutable keys, no volume of noncurrent overwritten objects, two PUTs per upload and one GET per invocation. The model counts one Vision request per successfully processed receipt and assumes duplicate events are deduplicated before OCR. No separate direct Object Storage downloads, image scan add-ons, public IPs for workers, paid support, external AI charges, domain registration, dedicated interconnect or application PVC are included. Base Yandex platform metrics are assumed, with no additional custom metric, trace or notification charges. Available free tiers are assumed to be unused by other spending in the same billing scope.

## Monthly estimate by service, RUB

| Service | 100 | 1,000 | 10,000 |
|---|---:|---:|---:|
| Managed Kubernetes control plane | 5,184.00 | 15,552.00 | 15,552.00 |
| Compute worker vCPU, memory and boot disks | 2,846.59 | 17,079.55 | 34,159.10 |
| Managed PostgreSQL compute and SSDs | 3,352.32 | 12,824.64 | 25,649.28 |
| PostgreSQL excess backup storage | 0.00 | 44.21 | 110.52 |
| Application Load Balancer | 7,574.40 | 7,574.40 | 7,574.40 |
| VPC NAT, public IPv4 and billed internet egress | 474.34 | 474.34 | 1,042.34 |
| Container Registry | 6.59 | 19.76 | 39.53 |
| Object Storage, including state allowance share | 0.00 | 23.74 | 293.32 |
| KMS, including one shared state key | 9.88 | 13.35 | 48.05 |
| Cloud Functions invocations and compute | 0.00 | 0.00 | 0.00 |
| Vision printed-text OCR | 52.84 | 528.40 | 5,284.00 |
| Monium log ingestion | 4.40 | 22.00 | 176.00 |
| Cloud DNS | 42.70 | 43.38 | 50.21 |
| Lockbox | 19.89 | 21.32 | 35.65 |
| Certificate Manager | 0.00 | 0.00 | 0.00 |
| **Total per scenario** | **19,567.95** | **54,221.10** | **90,014.40** |

The example dev stack with edge and receipts disabled is approximately **11,683.60 RUB/month** with the same running master, worker, database and state assumptions. Add the dev subtotal to the selected prod total if both environments run continuously. The 10,000-user case is a sizing scenario with average workers inside the configured autoscaling limits and a higher DB preset and disk than the prod example. These quantities require load and latency measurements before selection.

## Rate and calculation worksheet

Formulas use the rates below without intermediate rounding. `H` is 720, `U` is uploaded receipts, `I` is function invocations, `G` is monthly average raw and processed GiB, and `E` is ALB internet egress GiB. Apply progressive allowances once per applicable billing scope.

| Service | Reproduction formula and verified rate |
|---|---|
| Kubernetes master | Masters × H × (2 × 1.76 + 8 × 0.46). SKU families `mk8s.master.master_host_resources.*`. [Master sizes](https://yandex.cloud/en/docs/managed-kubernetes/concepts/master-configuration) · [Kubernetes pricing](https://yandex.cloud/ru/docs/managed-kubernetes/pricing) |
| Workers | Workers × H × (vCPU × 1.24 + RAM GiB × 0.33 + HDD GiB × 0.0048) using full-share standard-v3 vCPU and network HDD. [Compute pricing](https://yandex.cloud/ru/docs/compute/pricing) |
| PostgreSQL | Hosts × H × (vCPU × CPU rate + RAM GiB × RAM rate + SSD GiB × 0.0218). Dev uses v2 50% CPU at 1.0892 and RAM at 0.5649. Prod uses v3 100% CPU at 1.8792 and RAM at 0.5072. Backups are H × max(total backup GiB − total allocated host storage GiB, 0) × 0.00307. [Host presets](https://yandex.cloud/en/docs/managed-postgresql/concepts/instance-types) · [PostgreSQL pricing and backup allowance](https://yandex.cloud/en/docs/managed-postgresql/pricing) |
| ALB | 2 zones × 2 units × H × 2.63. Higher hourly throughput or connection peaks can move costs above this floor. [ALB pricing](https://yandex.cloud/ru/docs/application-load-balancer/pricing) |
| VPC and internet | H × (0.39528 NAT + 0.26352 active ALB IPv4) + max(E − 100, 0) × 1.42. NAT throughput stays within its separately documented 100 GiB allowance. [VPC pricing](https://yandex.cloud/en/docs/vpc/pricing) |
| Registry | H × registry GiB × 0.004575. [Container Registry pricing](https://yandex.cloud/ru/docs/container-registry/pricing) |
| Object Storage | G = U × (2 × raw days + 0.25 × result days) / (30 × 1024). Storage is H × max(G + 0.25 − 1, 0) × 0.0033. PUT is max(2U + 40 − 10,000, 0) / 1,000 × 0.5692. GET is max(I + 100 − 100,000, 0) / 10,000 × 0.46. [Storage pricing](https://yandex.cloud/ru/docs/storage/pricing) |
| KMS | 3 × H × 0.00439 for one active version per key and (2U + I + 50) / 10,000 × 3.16 for data key generation or decryption. Retained rotated key versions add cost. [KMS pricing](https://yandex.cloud/ru/docs/kms/pricing) |
| Functions and Vision | max(I × 0.25 × 2 / 3,600 − 10, 0) × 6.48 for compute, plus max(I / 1,000,000 − 1, 0) × 18.97. Printed-text OCR is U × 0.1321. Reprice if table, handwritten or multi-page recognition is used. [Functions pricing](https://yandex.cloud/ru/docs/functions/pricing) · [Vision pricing](https://aistudio.yandex.ru/ru/docs/ai-studio/pricing) |
| Monium | Ingested GB × 4.4 for the assumed logs. [Monium pricing](https://yandex.cloud/ru/docs/monium/pricing) |
| DNS and certificate | H × 0.0592 + public queries / 1,000,000 × 37.94. The selected managed certificate has no separate Certificate Manager charge. [Cloud DNS pricing](https://yandex.cloud/ru/docs/dns/pricing) · [Certificate Manager pricing](https://yandex.cloud/en/docs/certificate-manager/pricing) |
| Lockbox | H × 0.0274 for one active secret version + I / 10,000 × 3.79 for the model's read volume. [Lockbox pricing](https://yandex.cloud/ru/docs/lockbox/pricing) |

Compute, managed DB hosts and the ALB capacity floor drive most of the spend. The pilot can use restricted access with optional edge and receipt components disabled until required. Stop dev compute during idle windows if the team can tolerate the startup time and account for remaining disks and networking. Tune prod worker sizing using p95 latency, memory and node-hour measurements. Keep approved backup and retention periods and remove obsolete image tags. Use idempotency to avoid repeat Vision charges and control logs with redaction and sampling. Evaluate committed-volume pricing for stable production capacity after observing real use.
