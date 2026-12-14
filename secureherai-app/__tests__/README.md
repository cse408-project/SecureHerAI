# Client checks

Run these commands from `secureherai-app` after `npm ci`.

```sh
npm run typecheck
npm test -- --runInBand --watchAll=false
npm run build:web
npm run build:android:bundle
```

[Jest configuration](../jest.config.js) defines five projects. To run one project, use `npm run test:components`, `npm run test:logic`, `npm run test:screens`, `npm run test:services` or `npm run test:integration`. Use `npm run test:coverage` to collect coverage locally.

The client tests use mocks. For API authorization, private media access and SOS delivery checks, follow the [disposable test setup](../../README.md#verify). Use test accounts and a local inbox. The Android export checks JavaScript bundling. Native SIM delivery, push receipt and locked-screen behavior require a configured device.
