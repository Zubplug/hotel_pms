# LodgeCore SmartCall — Phase 2 Media VM Cost Optimization and Validation

**Assessment date:** 30 November 2026  
**Scope:** Provider, region, sizing, bandwidth, staging architecture and validation plan.  
**Restrictions observed:** No VM was purchased or provisioned. The existing LodgeCore EC2, DNS, firewall and production configuration were not changed.

## 1. Decision summary

The cheapest option that is technically acceptable for a production-oriented SmartCall media service is:

> **DigitalOcean CPU-Optimized Droplet, 4 vCPU / 8 GiB RAM, Amsterdam (`ams3`), Ubuntu Server LTS, 50–80 GiB SSD.**

Published plan price is approximately **$84/month**, with 5,000 GiB outbound transfer included. Add approximately $16.80/month if managed weekly backups are enabled at the published 20% backup rate, before tax and any overage. At the reference rate of approximately ₦1,368/USD, this is about **₦115,000/month compute**, or **₦138,000/month with the backup estimate**. Actual checkout pricing, taxes and payment conversion must be confirmed before purchase.

This is a cost-optimized production baseline, not a capacity guarantee. A 2 vCPU / 4 GiB VM is suitable only for a 5-call pilot after load testing. It should not be selected as the production baseline for the stated 25–50-call expansion target.

The recommended region is Amsterdam rather than Helsinki because it is a strong European connectivity point for Nigeria while remaining close to the existing Stockholm-hosted LodgeCore environment. This must be confirmed with latency, jitter and packet-loss tests from the actual hotel networks before approval.

## 2. Evidence basis and pricing caveat

Pricing below is based on public provider pages retrieved on 30 November 2026. It is not an account quote. Prices can differ by region, tax, IPv4 treatment, backup choice, payment method and provider availability.

The previous audit established that the existing LodgeCore production host is in AWS `eu-north-1` and must remain untouched. It has no capacity reservation for SmartCall and its network/firewall state is not ready for LiveKit. This phase therefore compares a separate VM only.

The planning currency conversion is **$1 ≈ ₦1,368**, using a 30 November 2026 public reference rate. [USD/NGN historical reference](https://www.investing.com/currencies/usd-ngn-historical-data)

## 3. Provider comparison

| Provider / region | Candidate | Public price | Included transfer | CPU model | Assessment |
|---|---|---:|---:|---|---|
| DigitalOcean Amsterdam `ams3` | CPU-Optimized 2 vCPU / 4 GiB | $42/mo | 4,000 GiB | Dedicated CPU | Good 5–10-call pilot; insufficient reserve for 50-call target |
| DigitalOcean Amsterdam `ams3` | CPU-Optimized 4 vCPU / 8 GiB | **$84/mo** | **5,000 GiB** | Dedicated CPU | **Recommended cost-optimized production baseline** |
| DigitalOcean Amsterdam `ams3` | Basic 2 vCPU / 4 GiB | $24/mo | 4,000 GiB | Shared CPU | Cheapest, but not preferred for a production media service |
| Hetzner Helsinki `hel1` | CPX21, 3 vCPU / 4 GiB | about $37.49/mo, excluding IPv4/VAT | Provider page lists generous EU traffic allowance; verify at checkout | Shared CPU | Very low cost; pilot or lower-scale production only |
| Hetzner Helsinki `hel1` | CPX31, 4 vCPU / 8 GiB | about $73.49/mo, excluding IPv4/VAT | Provider page lists generous EU traffic allowance; verify at checkout | Shared CPU | Cheapest 4/8 candidate, but less predictable CPU performance |
| Hetzner Helsinki `hel1` | Dedicated-resource alternative | about $101.49+/mo, plan-dependent | Verify current plan | Dedicated CPU | Strong isolation, but 16 GiB-class plan is more than SmartCall needs initially |
| AWS Stockholm `eu-north-1` | C7i-flex/M7i-flex-sized 4 vCPU class | Account quote required | Account/region dependent | AWS flex CPU | Operationally familiar, but exact price and transfer cost were not accessible |
| Vultr European region | 2/4 or 4/8 shared/dedicated plan | Console quote required | Plan and region dependent | Varies | Viable alternative, but no verified current exact quote in this audit |

DigitalOcean publishes the 2 vCPU/4 GiB and 4 vCPU/8 GiB CPU-Optimized prices and included transfer amounts, and lists Amsterdam as an available region. [DigitalOcean Droplet pricing](https://www.digitalocean.com/pricing/droplets) [DigitalOcean regional availability](https://docs.digitalocean.com/platform/regional-availability/)

Hetzner documents Helsinki as an available cloud location and publishes CPX plan sizing. Its CPX plans are shared-resource plans; Hetzner distinguishes them from CCX dedicated-resource plans for predictable CPU performance. [Hetzner locations](https://docs.hetzner.com/cloud/general/locations/) [Hetzner plan sizing](https://www.hetzner.com/European-cloud/) [Hetzner shared versus dedicated resources](https://docs.hetzner.com/cloud/servers/faq/)

Vultr’s official documentation confirms that exact rates vary by region and directs customers to its live pricing page/console for the current quote. [Vultr pricing guidance](https://docs.vultr.com/support/platform/billing/where-can-i-view-the-complete-pricing-for-all-vultr-products) [Vultr Cloud Compute](https://docs.vultr.com/product-overviews/cloud-compute)

## 4. Cost estimates

### Recommended DigitalOcean configuration

| Component | USD/month | NGN/month at ₦1,368/USD |
|---|---:|---:|
| CPU-Optimized 4 vCPU / 8 GiB | $84.00 | ~₦114,912 |
| Optional weekly backup estimate, 20% | $16.80 | ~₦23,000 |
| Public IP / platform extras | Confirm at checkout | Confirm at checkout |
| Estimated total without backup | **$84+** | **₦115k+** |
| Estimated total with backup | **$100.80+** | **₦138k+** |

The plan includes 5,000 GiB outbound transfer. This is substantially above the realistic pilot and normal hotel-usage estimates below. TURN relay traffic, logs, snapshots, monitoring, tax and excess transfer remain separate risks.

### Alternative estimates

| Configuration | USD/month | NGN/month | Intended use |
|---|---:|---:|---|
| DigitalOcean CPU-Optimized 2/4 | $42 | ~₦57.5k | 5-call pilot; load-test before any production use |
| DigitalOcean CPU-Optimized 4/8 | $84 | ~₦115k | Recommended production baseline |
| Hetzner CPX21 3/4 | ~$37.49 + IPv4/VAT | ~₦51.3k + extras | Cost-sensitive pilot/lower scale |
| Hetzner CPX31 4/8 | ~$73.49 + IPv4/VAT | ~₦100.6k + extras | Lower-cost 4/8, shared CPU |
| AWS equivalent | Account quote required | Account quote required | Use if AWS consolidation is worth the premium |

The Hetzner figures are based on the published June 2026 price table and exclude IPv4/VAT. The exact plan must be reconfirmed at order time because provider prices and availability change. [Hetzner 2026 price table](https://docs.hetzner.com/general/infrastructure-and-availability/price-adjustment/)

## 5. Region recommendation

### Primary recommendation: Amsterdam, DigitalOcean `ams3`

Reasons:

- European location close to the existing Stockholm deployment.
- Direct provider support for the required Linux VM and firewall model.
- Dedicated CPU on the recommended 4/8 plan.
- 5,000 GiB outbound transfer included, giving useful TURN headroom.
- Straightforward staging/production separation.

### Secondary candidate: Helsinki, Hetzner `hel1`

Helsinki is geographically closest to the existing AWS region and is attractive on price. It is a valid candidate if measured Nigeria-to-Helsinki latency is materially better and the shared CPU behavior is acceptable. It should not be selected based on price alone.

### Validation requirement

Before approval, run tests from:

- Stanzel hotel network.
- At least one Nigerian mobile network.
- Existing LodgeCore production host, without changing it.

Measure DNS lookup, TCP/TLS handshake, WebSocket connection, UDP reachability, RTT, jitter, packet loss and TURN fallback. Select the region on observed call quality, not geographic assumptions.

## 6. Expected capacity by VM size

These are planning estimates for audio-only two-way calls using LiveKit as an SFU. They exclude video, recording, transcription, SIP, transcoding and enhanced noise cancellation.

| VM | 5 calls | 10 calls | 25 calls | 50 calls | Recommendation |
|---|---|---|---|---|---|
| 2 vCPU / 4 GiB shared | Suitable after test | Possible with reserve risk | Not recommended | Not suitable | Pilot only |
| 2 vCPU / 4 GiB dedicated | Suitable | Suitable with monitoring | Borderline | Not recommended | Small production only |
| 4 vCPU / 8 GiB shared | Suitable | Suitable | Possible after test | Reserve risk | Budget option |
| **4 vCPU / 8 GiB dedicated** | **Suitable** | **Suitable** | **Suitable after test** | **Target baseline; verify** | **Recommended** |

Planning resource envelope:

- 5 calls: below 0.5 vCPU and 0.5–1 GiB RAM.
- 10 calls: 0.5–1 vCPU and 1–2 GiB RAM.
- 25 calls: 1–2 vCPU and 2–3 GiB RAM.
- 50 calls: 2–3 vCPU and 3–5 GiB RAM.

These values are engineering estimates, not measured LiveKit capacity. The 4/8 recommendation preserves space for the OS, Docker, monitoring, TLS, TURN overhead and operational spikes.

## 7. Realistic hotel bandwidth model

The prior audit’s continuous-peak figures are useful for worst-case transfer ceilings but are not a realistic hotel bill. For planning, use:

- 8 active service hours/day.
- 30 days/month.
- Approximately 0.4 Mbps aggregate server traffic per active two-way audio call, including protocol overhead.
- Separate TURN multiplier of 1.0–2.0 depending on how often direct UDP connectivity succeeds.

| Peak simultaneous calls | Example average active calls during service | Estimated monthly media transfer before TURN multiplier | Planning range with TURN |
|---:|---:|---:|---:|
| 5 | 1.5 | ~65 GB | ~65–130 GB |
| 10 | 3 | ~130 GB | ~130–260 GB |
| 25 | 7.5 | ~324 GB | ~324–648 GB |
| 50 | 15 | ~648 GB | ~648 GB–1.3 TB |

This model is an assumption, not measured usage. The 5,000 GiB DigitalOcean allowance and the European Hetzner allowance are comfortably above these expected volumes. A high TURN percentage, long call duration, 24-hour staff usage or recording can invalidate the estimate.

## 8. Staging deployment design

No deployment was performed. The proposed staging topology is:

```text
Staging LodgeCore API
        |
        | short-lived room-token request over HTTPS
        v
Dedicated staging LiveKit VM
        |-- livekit-server in Docker Compose
        |-- Caddy or equivalent TLS edge
        |-- optional embedded TURN
        |-- node/container metrics
        v
Staging guest and staff clients
```

Proposed VM baseline:

- Ubuntu Server LTS, x86_64.
- 4 vCPU / 8 GiB RAM for staging if the staging environment will run the full load test; 2/4 is adequate for functional testing only.
- 50–80 GiB SSD; no media recording by default.
- One staging SmartCall hostname and, if TURN/TLS is enabled separately, one TURN hostname.
- Docker Engine and Docker Compose.
- LiveKit server pinned to a tested version rather than `latest`.
- Secrets supplied through a protected environment/secret store, never committed to Git.
- CPU/memory limits and restart policy for the container.
- Persistent configuration/log volumes with rotation; no uncontrolled media retention.

LiveKit’s current deployment documentation requires trusted TLS and a public endpoint. Its documented defaults include API/WebSocket port 7880 behind TLS termination, TCP fallback 7881, UDP media 50000–60000, optional UDP mux 7882, and TURN/TLS 5349. If there is no load balancer, LiveKit documents configuring TURN/TLS on 443. The final port set must match the tested configuration. [LiveKit deployment](https://docs.livekit.io/transport/self-hosting/deployment/) [LiveKit firewall ports](https://docs.livekit.io/transport/self-hosting/ports-firewall/)

## 9. Firewall and security design

Allow only:

- TCP 443 for HTTPS/WSS and, if explicitly configured, TURN/TLS.
- TCP 80 only for certificate issuance/redirects if required.
- TCP 7881 for ICE/TCP fallback.
- UDP 50000–60000, or a deliberately reduced tested range, for ICE/UDP.
- UDP TURN port only if TURN/UDP is intentionally enabled.
- SSH only from an administrative allowlist or through a management channel.

Do not expose LiveKit API port 7880 directly to the public internet when a TLS reverse proxy is used. Do not open broad UDP ranges beyond the selected media configuration. Add rate limiting at the token endpoint, short-lived room tokens, room authorization, certificate-expiry alerts, host patching, log rotation and DDoS/provider-abuse monitoring.

SmartCall must remain optional for the desktop applications. Offline Front Desk and POS must not wait for LiveKit, resolve a LiveKit hostname, or require a media token to complete local operations.

## 10. Load-test procedure

Run in staging only, using test accounts and synthetic audio. Do not use real guest data or production tokens.

1. Validate one-to-one calls, reconnects, department routing, missed calls and transfer behavior.
2. Run 5 concurrent calls for 30 minutes.
3. Run 10 concurrent calls for 30 minutes.
4. Run 25 concurrent calls for 60 minutes.
5. Run 50 concurrent calls for 60 minutes, only if the previous stage passes.
6. Repeat each stage with 25–50% of clients forced through TURN/TLS.
7. Add reconnect storms: disconnect 10–20% of clients and reconnect them simultaneously.
8. Measure CPU, RSS, load average, packet loss, jitter, RTT, WebSocket errors, ICE candidate success, TURN percentage, call setup time and unexpected room termination.
9. Repeat from the Stanzel network and at least two Nigerian mobile/ISP paths.
10. Record acceptance thresholds before testing; do not declare capacity based only on “the calls connected.”

Suggested acceptance gates:

- No unexplained call drops during steady-state runs.
- 99% of call setups complete within the agreed target.
- Packet loss and jitter remain within the audio quality target.
- Host CPU remains below 70% sustained and memory below 70%.
- No swap activity during the 50-call run.
- TURN fallback remains within the budgeted transfer assumption.
- A container restart or VM reboot test has a documented recovery result.

## 11. Operational recovery

Before production approval, define:

- Version-pinned image rollback.
- Configuration and secret backup without exposing secrets.
- TLS renewal recovery.
- VM snapshot/restore process.
- Monitoring escalation and on-call ownership.
- Provider outage fallback, including a temporary LiveKit Cloud or alternate-region decision.
- A client behavior that fails gracefully when SmartCall is unavailable.

No database or accounting data should be stored as the source of truth in LiveKit. LodgeCore remains authoritative for users, permissions, department routing and business records.

## 12. Risks and limitations

- No actual provider VM was created, so price, availability and performance were not directly validated.
- Public bandwidth allowances do not guarantee a particular route quality to Nigeria.
- Shared CPU plans can experience noisy-neighbor effects; dedicated CPU is preferred for production.
- TURN relay traffic can multiply bandwidth and cost.
- Recording, transcription, video or audio enhancement requires a new sizing exercise.
- Provider DDoS protection does not eliminate application-level abuse or credential compromise.
- Exact AWS pricing and existing account discounts remain unknown.
- The existing production EC2 remains intentionally untouched.

## Final recommendation for approval

Approve a **staging-only validation** on a separate **DigitalOcean Amsterdam CPU-Optimized 4 vCPU / 8 GiB VM**, with an estimated base cost of **$84/month (~₦115k/month)** and optional backups bringing the planning estimate to approximately **$100.80/month (~₦138k/month)**.

Do not provision it yet under the current audit restriction. First approve the provider/region, confirm the current checkout quote, run the latency tests, and agree on the load-test acceptance thresholds. After successful 5/10/25/50-call tests, the same VM class is the recommended initial production baseline. If Amsterdam connectivity is materially worse than Helsinki, use the Hetzner Helsinki 4/8 candidate only after accepting shared-CPU variability and reconfirming its current price and IPv4/traffic terms.
