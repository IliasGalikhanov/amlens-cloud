# AMLens Cloud architecture

The current application is a Go modular monolith with a React and TypeScript frontend served by Caddy. Docker Compose starts two non-root containers with read-only root filesystems. Caddy listens on `8080` and proxies same-origin `/api/*` to Go on `8000`. Go validates three Parquet inputs, builds the transaction graph and stores analysis snapshots and CSV exports in SQLite. The regular workspace is shared by all callers. The separate public Compose option serves only synthetic data.

```mermaid
flowchart LR
  user[Approved HTTPS clients]
  operator[Operator or CI on trusted private route]
  tls[Certificate Manager]
  reg[Container Registry]
  raw[(Raw uploads)]
  output[(Processed data)]
  trigger[Object-created trigger]
  vision[Vision OCR]
  signer[Authorized signed URL broker]
  fn[Receipt Cloud Function]
  state[(Separate encrypted Terraform state)]
  nat[NAT Gateway]

  subgraph vpc[Environment VPC]
    subgraph za[Zone A]
      subgraph pa[Public edge subnet]
        alba[ALB node]
      end
      subgraph wa[Private workload subnet]
        ma[Kubernetes control plane member]
        na[Private Kubernetes worker]
        da[(Private PostgreSQL host)]
      end
    end
    subgraph zd[Zone D]
      subgraph pd[Public edge subnet]
        albd[ALB node]
      end
      subgraph wd[Private workload subnet]
        md[Kubernetes control plane member]
        nd[Private Kubernetes worker]
        dd[(Private PostgreSQL host)]
      end
    end
    subgraph z3[Third supported zone in prod]
      p3[Public edge subnet]
      subgraph w3[Private workload subnet]
        m3[Kubernetes control plane member]
        n3[Private Kubernetes worker]
      end
    end
  end

  user -->|One ALB public IPv4 443| alba & albd
  tls --> alba & albd
  operator -->|Private Kubernetes API| ma & md & m3
  alba & albd -->|TCP 30808 default| na & nd & n3
  na & nd & n3 -->|TCP 6432| da & dd
  da <-->|Managed replication| dd
  na & nd & n3 -->|HTTPS via private route| nat
  nat --> reg
  user -->|Authorized upload request| signer
  signer -.->|Short-lived PUT URL| user
  user -->|Signed PUT stays authorized| raw
  raw --> trigger --> fn
  raw -->|Read| fn
  fn -->|Write| output
  fn -->|If enabled| vision
  fn -->|VPC service subnet TCP 6432| da & dd
  operator -.->|Terraform S3 state read and write| state
```

The diagram shows prod with optional edge and receipt components enabled. In the supplied dev example, the control plane, worker and DB each have one member in zone D. Actual placement is configurable. Yandex requires subnets in every service-required zone for an attached function and at least one IP-bearing VPC resource. Confirm AZs per service and folder before provision, particularly any third Kubernetes zone. [Kubernetes availability](https://yandex.cloud/en/docs/managed-kubernetes/concepts/) · [Functions networking](https://yandex.cloud/en/docs/functions/concepts/networking) · [Yandex placement guidance](https://yandex.cloud/en/recommendations)

## Network and trust boundaries

| Flow | Control |
|---|---|
| Client to ALB | Configured IPv4 CIDRs on TCP 80/443. HTTP only redirects to HTTPS. Open ingress requires an explicit opt-in and approved workload. Port 30080 is reserved for Yandex-managed ALB health sources. |
| ALB to workloads | From edge subnet CIDRs to the one ingress NodePort, default 30808. Target probes use the same port and `/api/health`. Gwin supplies private worker targets. |
| Admin and CI to Kubernetes | Internal master endpoint only. API ingress on 443/6443 from configured trusted routed CIDRs. Cloud IAM is paired with Kubernetes namespace RBAC. |
| Workers to PostgreSQL | Worker group to DB group on TCP 6432. The database host and node interfaces have no public IP. |
| Functions to PostgreSQL | TCP 6432 from the platform-assigned Functions network range `198.19.0.0/16` when receipt integration is enabled. The service has no customer-attached function security group. Any other function using this VPC would share the source range, so restrict VPC attachment at IAM level and require a scoped database credential and verified TLS. |
| Private egress | Workers use managed NAT for HTTPS. Restrict `worker_https_cidrs` further if approved destination ranges are stable. Explicit VPC resolver and node identity rules support system traffic. DB hosts have only explicit client ingress, self group replication and DNS. The function uses provider-managed internet connectivity for Vision/Storage. |
| Internal traffic | Master/worker system traffic and Calico Pod/Service traffic require dedicated platform rules. Deploy workload-level default-deny policies with explicit Caddy-to-Go, API-to-database and DNS allowances, and block pod access to node metadata. |
| Signed-object data | Direct upload uses a time-limited trusted Object Storage request. Private bucket authorization and KMS remain in force. The ALB is the application's single internet entry point. Object Storage accepts signed uploads through its own service endpoint. |

Use dedicated VPCs and folders. Do not route the current unauthenticated regular workspace to the public internet. Before production work with financial data, require approved application access control and data ownership. ALB does not implement application authentication. Its single frontend target preserves Caddy's routing and permits uploads and same-origin APIs. The route timeout is configurable to cover the existing synchronous import path, subject to testing maximum import size and latency. [ALB security groups](https://yandex.cloud/en/docs/application-load-balancer/concepts/application-load-balancer) · [Managed Kubernetes security](https://yandex.cloud/en/docs/managed-kubernetes/operations/connect/security-groups)

## Dev and prod

| Feature | Dev example | Prod example |
|---|---|---|
| VPC | Two zone pairs | Three zone pairs, adding any required Functions zones |
| Control plane | One private master | Three private masters across three zones |
| Workers | One fixed 2 vCPU / 4 GiB worker, 32 GiB disk | 4 vCPU / 8 GiB, 64 GiB, 1–3 workers per zone across three zones |
| Database | One `b2.medium` host, 10 GiB SSD | Two `s3-c2-m8` hosts across zones, 50 GiB SSD each, automatic failover |
| PostgreSQL backups | Daily 00:00 UTC, 7 days | Daily 00:00 UTC, 28 days |
| Maintenance | Wednesday | Sunday |
| Storage | 7-day raw, 14-day processed retention | 30-day raw, 90-day processed and 30 days of noncurrent-version retention |
| Deletion protection | Encrypted shared state protected | Same state protection plus DB, data KMS keys, managed certificate and reserved address |
| Edge and receipt processing | Optional, default closed | Optional, default closed. Configure two ALB zones and approve access before opening. |
| Observability | Stable IDs and service metrics | Same IDs for Monium dashboards and alerts, with optional native logs on eligible accounts |

Yandex is migrating Cloud Logging customers to Monium. The Terraform examples leave legacy service logs disabled. Enable them only if the cloud account supports them. DevOps should connect application telemetry and alerting to Monium. [Logging migration](https://yandex.cloud/en/docs/monium/logs/logging-migration) · [Monium resource logs](https://yandex.cloud/en/docs/monium/logs/quickstart-resources)
