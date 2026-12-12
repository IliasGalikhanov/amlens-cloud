# Managed PostgreSQL

Creates private PostgreSQL hosts, daily backup policy, weekly maintenance, and an initial database and owner. In prod, two or more zones and no cascading replication source enable managed automatic failover. Send application connections to the output read/write FQDN on `6432` using `sslmode=verify-full` and the recommended Yandex CA. Test reconnection after failover. [Yandex PostgreSQL HA](https://yandex.cloud/en/docs/managed-postgresql/qa/ha) · [TLS connection settings](https://yandex.cloud/en/docs/managed-postgresql/operations/connect)

The owner password uses Terraform's ephemeral sensitive input and the provider's write-only password argument. Supply it again for apply and increment `owner_password_version` when rotating. Use a scoped runtime database user distinct from the owner. The runtime password belongs in Lockbox and is passed to the receipt function by reference.
