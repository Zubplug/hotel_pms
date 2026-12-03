# Desktop offline regression suite

LodgeCore Desktop currently has no independent .NET test project. The repeatable
acceptance suite below is therefore the release gate, supplemented by local
repository/synchronization integration tests when a Windows runner is available.
Run it against a disposable local SQLite profile, never a customer's live local
database.

## Automated/static checks

1. Restore and build `apps/desktop/LodgeCore.Desktop/LodgeCore.Desktop.csproj`
   for the supported Windows runtime identifier.
2. Confirm `LocalDbContext` migrations create local terminal, outlet,
   operator-session, order, payment, KOT and outbox tables.
3. Confirm `SyncEngine` uses stable event IDs and does not enqueue a duplicate
   after an acknowledged retry.
4. Confirm terminal credentials and terminal ID are read from local secure
   storage/SQLite and are not regenerated during entitlement refresh.

## Manual Windows acceptance gate

1. Disconnect the network before launch. Start the app, authenticate with the
   cached operator, and confirm the provisioned property/outlet/terminal load.
2. Open Front Desk, search a cached reservation, perform a room operation, and
   create a reservation change. Confirm both remain available after restart.
3. Open POS, start the existing terminal shift, create an order, print/send a
   KOT, record a payment, and verify the local receipt and local queue.
4. Close and restart while offline. Confirm the order, payment, KOT and shift
   state remain present and no second operator session is created.
5. Restore the network. Confirm the outbox drains once, retries are safe, and
   a second sync does not create duplicate cloud orders/payments/KOTs.
6. Change a property entitlement in a test environment, sync once, and verify
   terminal ID and device credential remain unchanged. A revoked terminal must
   be blocked; a valid terminal retains offline operation until an authoritative
   server restriction is returned.
7. Repeat with a gateway timeout and with the app terminated during sync.
   Pending events must remain retryable rather than duplicated or deleted.

Record build number, Windows version, database path, terminal ID hash, test
operator, timestamp, offline duration, and pass/fail evidence. Never record
credentials or raw device secrets.
