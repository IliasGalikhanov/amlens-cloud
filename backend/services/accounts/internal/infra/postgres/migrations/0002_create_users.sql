-- People who sign in. Passwords are stored only as bcrypt hashes.
CREATE TABLE accounts.users (
    id            uuid        PRIMARY KEY,
    email         text        NOT NULL,
    password_hash text        NOT NULL,
    role          text        NOT NULL CHECK (role IN ('admin', 'analyst')),
    created_at    timestamptz NOT NULL,
    CONSTRAINT users_email_key UNIQUE (email)
);
