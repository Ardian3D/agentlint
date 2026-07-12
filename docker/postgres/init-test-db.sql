-- Create isolated test databases for AgentLint integration tests.
-- Runs only on first volume initialization of the Postgres container.
CREATE DATABASE agentlint_test;
CREATE DATABASE agentlint_ai_test;
CREATE DATABASE agentlint_api_test;
