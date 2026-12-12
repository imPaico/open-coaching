CREATE TABLE subscription_plans(id TEXT PRIMARY KEY NOT NULL, data TEXT NOT NULL);
CREATE TABLE client_subscriptions(id TEXT PRIMARY KEY NOT NULL, client_id TEXT NOT NULL REFERENCES clients(id), plan_id TEXT NOT NULL REFERENCES subscription_plans(id), data TEXT NOT NULL);
CREATE INDEX client_subscriptions_client ON client_subscriptions(client_id);
PRAGMA user_version=13;
