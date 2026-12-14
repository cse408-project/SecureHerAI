# Testing the SecureHerAI API

From `secureherai-api`, run `./mvnw test` on macOS or Linux, or `.\mvnw.cmd test` on Windows. The test profile uses H2 in memory. The test suite covers application behavior while the smoke checks use PostgreSQL.

Follow the [local startup instructions](../README.md#run-locally) to connect Spring Boot directly to Supabase. Check `/api/isOk` after startup. Use disposable test accounts for the [API smoke scenarios](../README.md#verify), and enable legacy email-code authentication only for that separate test.

See [the implementation plan](../PLAN.md#release-verification) for the live Firebase, Supabase Storage, and notification checks.
