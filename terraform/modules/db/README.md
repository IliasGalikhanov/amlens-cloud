# Managed PostgreSQL

Creates private PostgreSQL hosts, daily backup policy, weekly maintenance, and an initial database and owner. In prod, two or more zones and no cascading replication source enable managed automatic failover. Send application connections to the output read/write FQDN on `6432` using `sslmode=verify-full` and the recommended Yandex CA. Test reconnection after failover. [Yandex PostgreSQL HA](https://yandex.cloud/en/docs/managed-postgresql/qa/ha) · [TLS connection settings](https://yandex.cloud/en/docs/managed-postgresql/operations/connect)

The owner password uses Terraform's ephemeral sensitive input and the provider's write-only password argument. Supply it again for apply and increment `owner_password_version` when rotating. Use scoped runtime database users distinct from the owner and store their passwords in Lockbox.

## Service logins

The proposed names follow [A9](../../../deploy/README.md). Confirm the names and grants with whiteRR before deployment. Connection Manager generates independent credentials on creation. Retrieve them through the authorized secret workflow for the corresponding Kubernetes DSNs. No service password is a Terraform input or output.

| Login | Schema | Kubernetes Secret field |
|---|---|---|
| accounts_svc | accounts | ACCOUNTS_DATABASE_URL |
| transactions_svc | transactions | TRANSACTIONS_DATABASE_URL |
| scoring_svc | scoring | SCORING_DATABASE_URL |

Terraform assigns access to `amlens` through the provider's `permission` block. The [migration code](../../../backend/platform/postgres/migrate.go) runs `CREATE SCHEMA IF NOT EXISTS` on startup. After provisioning, the database owner should review the following SQL in `amlens` for the agreed migration policy. It is not executed by Terraform.

```sql
GRANT CONNECT, CREATE ON DATABASE amlens TO accounts_svc, transactions_svc, scoring_svc;
SELECT rolname, has_database_privilege(rolname, 'amlens', 'CONNECT') AS can_connect,
       has_database_privilege(rolname, 'amlens', 'CREATE') AS can_create_schema
FROM pg_roles WHERE rolname IN ('accounts_svc', 'transactions_svc', 'scoring_svc');
```

CREATE permits new schemas throughout the database. Verify existing schema ownership before the first migration and test that each login cannot write to the other services' tables. When migrations run in separate jobs, review revoking CREATE from runtime roles and disabling startup migrations.
