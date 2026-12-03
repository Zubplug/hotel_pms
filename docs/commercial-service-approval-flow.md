# Professional service approval flow

Professional services are not treated as ordinary self-service add-ons.

1. A customer opens `/portal/subscription`, selects a service and chooses **Request approval**.
2. LodgeCore validates the product, price, property scope and organisation, then creates a `CommercialServiceRequest` in `REQUESTED` state. No invoice, payment or entitlement is created.
3. HQ opens `/hq/service-requests` and either rejects the request or approves it. The approval amount is captured from the immutable catalog price and the decision is written to `AuditLog`.
4. After approval, the customer sees the request in the portal and chooses **Pay approved request**. The checkout endpoint accepts only that request's organisation, product, price and `APPROVED` status, then moves it to `PAYMENT_PENDING`.
5. Flutterwave verifies the payment through the signed webhook. The handler is idempotent through `BillingEvent`, creates one invoice and one balanced professional-services journal, then marks the request `PAID`. It does not create a hotel subscription or alter hotel entitlements.
6. HQ fulfils the work and marks the request `COMPLETED`, creating an audit entry. Rejected or cancelled requests cannot be paid.

Monthly recurring services (Premium Support and Dedicated Account Manager) now create a dedicated Flutterwave payment plan after approval. The first checkout subscribes the customer to that plan; subsequent successful or failed provider charges are reconciled through the signed webhook into the dedicated service-subscription record and separate invoice/journal records. Customers can cancel from the portal, which cancels the provider subscription or its customer-specific payment plan.

All one-time services remain one-time permanently. They never create a recurring service subscription, never expire automatically, and never recharge the customer.

Migration `20261203120000_commercial_service_approvals` is already the request foundation. Migration `20261203130000_recurring_commercial_services` adds the recurring service records and must be applied before enabling recurring service checkout in production.
