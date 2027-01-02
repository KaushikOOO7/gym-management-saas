# GymFlow local development

Use Node 24 and npm 11. This repository has separate npm projects at the root and in each app. Install dependencies from each lockfile on the operating system where you run them. Windows native binaries in a shared node_modules directory cannot run on Ubuntu.

## PostgreSQL

The verified Ubuntu setup uses the existing native PostgreSQL cluster for development on localhost port 5432 and the Compose test service on 127.0.0.1 port 55432. Both Compose ports are restricted to loopback. The test service trusts local connections and must contain only disposable test fixtures.

From the repository root run the following.

```sh
docker compose config --quiet
docker compose up -d --wait postgres-test
docker compose ps
```

On a machine with no native development database, check that port 5432 is free and the configured development login matches Compose before running `docker compose up -d --wait postgres`. Keep existing database volumes.

## Backend

Use the existing ignored `apps/api/.env`. For a new checkout, create that file from the sample only if no file exists. Supply your local development `DATABASE_URL`, a private random `JWT_SECRET`, `JWT_EXPIRES_IN`, `NODE_ENV=development` and `PORT=5000`. Set a separate random `QR_SIGNING_SECRET` for production. The local fallback is the configured JWT key. Set `WEB_ORIGINS` to the comma separated list of exact website origins. Production requires an explicit allowlist for browser access.

```sh
cd apps/api
npm ci
npx prisma validate
npx prisma generate
npx prisma migrate status
npx prisma migrate deploy
npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code
npm run test:prepare
npm test
npm run dev
```

Review pending SQL before deploying it to any existing development database. The gateway constraint migration requires unique non-null provider account IDs and credential references. Prisma status checks the migration ledger. A zero exit code from the diff checks schema agreement. Verify `GET /api/health` returns a connected database.

The integration fixtures and `test:prepare` use the shell variable `TEST_DATABASE_URL` or the local test URL specified in `apps/api/.env.example`. The guard requires the database name `gym_management_test`, loopback, port 55432 and no query parameters. Tests allocate distinct gyms and account bindings. They leave those fixtures in the test database and never truncate tables. Keep real delivery workers disconnected from test data.

## Owner website

Run in a separate terminal with the API running.

```sh
cd apps/web
npm ci
npm run typecheck
npm run build
npm start
```

Open [the dashboard](http://localhost:3000). The default API is localhost on port 5000. For a different backend set `NEXT_PUBLIC_API_URL` in `apps/web/.env.local` before building. Use `npm run dev` for interactive development. The production build bundles Manrope locally.

Register the gym, add the owner's WhatsApp number with country code in Settings, then create staff and members. Use **Members → Enable login** for a member with a unique email. Choose a strong password and give it to that member through a private channel. **Memberships** accepts durations in months. For a manual payment, check the actual payment first and enter its genuine transaction reference in **Payments**. Opening a payment app does not confirm a payment.

### Repeat the owner browser checks

Build apps/web with the default local API origin. Stop any development servers on ports 3000 and 5000. With Chrome installed, use a temporary Playwright driver and the migrated test database. Run these commands from the repository root on Ubuntu.

```sh
npm install --prefix /tmp/gymflow-browser --no-audit --no-fund --ignore-scripts playwright-core@1.66.1
cd apps/api
NODE_PATH=/tmp/gymflow-browser/node_modules npm run test:owner
```

The runner starts the API with isolated test configuration and the compiled owner site, then stops both after the test. It records test fixtures only. Run the Sheets mapping checks from the repository root with `node --test infrastructure/n8n/gymflow-sheets.test.cjs`.

## Member mobile app

```sh
cd apps/mobile
npm ci
npm run typecheck
npm test
npx expo export --platform all --output-dir /tmp/gymflow-native-export
npm start
```

The mobile integration tests require the API dependencies, generated Prisma client and migrated local test database. They use a local Express listener and a test implementation of the storage interface. The production app uses Expo Secure Store.

Set `EXPO_PUBLIC_API_URL` in `apps/mobile/.env` to a reachable API origin. Android emulators default to 10.0.2.2 port 5000, iOS simulators to localhost port 5000. A physical phone needs a reachable development host or HTTPS endpoint. Public variables must contain no credentials. Use a development build compatible with SDK 52.

See [verification and external configuration](gymflow-verification-2027-01-02.md) for the tested scope, remaining device checks and provider setup.
