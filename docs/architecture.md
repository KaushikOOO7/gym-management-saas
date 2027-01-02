# GymFlow — System Architecture

```mermaid
flowchart LR
  Owner["Owner Website (Next.js 15)"] --> API["GymFlow API (Express 5 + Prisma 7)"]
  Mobile["Member Mobile App (Expo / React Native)"] --> API
  API --> PG[("PostgreSQL (Multi-Tenant)")]
  API --> Razorpay["Razorpay (Per-Gym)"]
  API --> Outbox["Notification Outbox"]
  Outbox --> n8n["n8n / WhatsApp Business API"]
```

## Tenant Isolation
Every gym-scoped table (`Member`, `MembershipPlan`, `Membership`, `Payment`, `Receipt`, `Attendance`, `AutomationConfig`, `AuditLog`) carries a `gymId` foreign key. All authenticated routes derive `gymId` from the verified JWT (`req.user.gymId`), never trusting client-supplied tenant IDs.

## Payment Finalization
1. Server derives exact amount from `MembershipPlan.price`.
2. Pending `Payment` is created with idempotency key.
3. Manual UPI remains `PENDING` until authorized staff verifies UTR; Razorpay finalizes via verified webhook/signature.
4. `Membership` activates transactionally and exactly one `Receipt` is issued.
