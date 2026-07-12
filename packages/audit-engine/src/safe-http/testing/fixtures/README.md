# TLS test fixtures (not production secrets)

Self-signed certificate and key used only by low-level transport integration tests.

- `self-signed-cert.pem` / `self-signed-key.pem` — local loopback HTTPS server material.
- CN=`localhost`; intentionally untrusted by production TLS policy (`rejectUnauthorized: true`).
- Not used in runtime product code; excluded from production package exports.
