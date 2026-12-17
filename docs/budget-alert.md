# Budget Alert

As of 5 December 2026, the Yandex Cloud Billing reference and the initialized v0.253.0 provider schema list `yandex_billing_cloud_binding` as the only billing resource. A Billing API budget exists independently of the provider. Budget Alert is the required manual Yandex Cloud service configuration after Terraform provisioning. The initial service account and credential issuance are bootstrap prerequisites.

[Yandex Billing Terraform reference](https://yandex.cloud/en/docs/billing/tf-ref) · [Budget configuration](https://yandex.cloud/en/docs/billing/operations/budgets)

## Console procedure

1. Open **Yandex Cloud Billing → Billing accounts** and choose the intended billing account. The operator needs the billing `editor` role, and recipients need at least `viewer`.
2. Open **Budgets → Create budget**. Use `amlens-dev-monthly` for dev and repeat with `amlens-prod-monthly` if separate limits are approved.
3. Select **Cost** to use the undiscounted spend basis from FinOps. Enter the approved monthly amount in the billing account's currency. Start with the applicable environment total plus a reviewed contingency, such as 20%. Select a monthly tracking period and set the end date if the console requires it.
4. Under **Scope**, select the target cloud and intended folder. Include all services in that folder. Include the dedicated state folder in the chosen budget or track its small shared cost in a separate billing row so it is counted once.
5. Under **Notify**, select the owner and one backup recipient. Add percentage thresholds of **50%** for early review, **80%** for investigation, **100%** for escalation and optionally **120%** for overrun. Use threshold-specific recipients when useful.
6. Select **Create**. Reopen the budget and verify the amount, period, scope, recipients and thresholds. A reached threshold sends notifications and leaves resource usage running.

## Defense evidence

Completion is pending review of the billing owner's evidence. Use the [dev evidence request](cloud-defense-runbook.md#prepared-evidence-request-for-the-infrastructure-owner) to request an appropriately redacted copy.

- Screenshots of the budget list and detail view showing its name, type, amount, currency, monthly period and scoped folders.
- Screenshot of the thresholds and notification recipient roles or masked aliases. Redact names, emails, billing account identifiers and payment details.
- Record the creation date and responsible owner. If an alert has fired, show a redacted copy of the received notification and match its threshold to the budget history. Otherwise report that notification delivery awaits a real threshold crossing.
