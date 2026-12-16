# SecureHerAI Expo client

With Node.js 24 installed, run `npm ci` and `npm run web` from this directory. Open `http://localhost:8081`. Start the Spring Boot API separately using the [local setup guide](../README.md#run-locally).

For a native development build, follow the [Android USB setup](../TEST_GUIDE.md#3-test-on-an-android-phone). Firebase Google sign-in uses the native module. See [the environment example](.env.example) for the API URL and Firebase settings.

Run `npm run typecheck`, `npm test`, and `npm run build:web` to verify the client. `npm run build:android:bundle` verifies the Android JavaScript bundle.
