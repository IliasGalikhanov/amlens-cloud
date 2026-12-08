# Application Load Balancer

Creates one public-IP ALB, unencrypted HTTP redirect and HTTPS listener, optional DNS-validated managed certificate, and optional A record in an existing authoritative Cloud DNS zone. You can also supply an issued Certificate Manager ID. Corporate client CIDRs are the default intent. Broader than /8 requires an explicit opt-in for a workload approved for public exposure.

Terraform manages listeners, routes, health checks and the target group. Gwin populates the target list through its Service attachment. The group has no healthy targets until DevOps deploys that Service and controller. ALB checks `/api/health` through Caddy on the selected NodePort. [Gwin attachment](https://yandex.cloud/en/docs/application-load-balancer/tools/gwin/gwin-alb-attachment)
