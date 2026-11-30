# LodgeCore SmartCall — Zero-Cost Infrastructure Strategy

**Assessment date:** 30 November 2026  
**Objective:** Validate a small audio-only SmartCall pilot with no additional monthly infrastructure commitment.  
**Status:** Investigation only. No VM was provisioned, no service was installed, and the existing production EC2 was not modified.

## 1. Executive conclusion

There are two technically credible zero-dollar paths:

1. **Safest and simplest:** run a strictly capped, temporary five-call pilot on the existing LodgeCore EC2, only after explicit approval and a rollback-ready change window.
2. **Better isolation with free-tier risk:** use Oracle Cloud Always Free ARM compute, if an eligible account already exists and capacity is available.

For the first pilot, the recommended order is:

> **Use the existing EC2 only for a short, controlled five-call pilot. Do not make it a permanent media host.**

The existing host has 2 vCPU and 8 GiB RAM, with low utilization measured during the previous audit. A pilot can be bounded with a hard container limit of approximately **0.5–0.75 vCPU and 1–1.5 GiB RAM**, no recording, no video, no transcription, no egress/ingress workers and no media retention. This leaves most resources for LodgeCore, but it is still a shared production failure domain.

Oracle Cloud is the best external free-tier candidate, but it is not as operationally predictable: the Always Free A1 allocation is ARM-based, limited to the account’s home region, subject to capacity shortages, and idle instances may be reclaimed. It also requires card verification. It should be treated as a staging or pilot alternative, not a production guarantee.

## 2. Existing EC2 pilot assessment

The previous audit observed:

- AWS `m7i-flex.large`, 2 vCPU / 8 GiB RAM.
- Ubuntu 24.04 LTS, x86_64, Docker already installed.
- Approximately 1–5.5% CPU in sampled CloudWatch points.
- Host CPU idle approximately 97–99% at inspection.
- Approximately 19 GiB free root storage.
- Current production workloads: LodgeCore PMS, public website, Stanzel application, Nginx and deployment tooling.
- UFW currently allows only SSH, HTTP and HTTPS; no LiveKit UDP media listener exists.

### Feasibility

**Technically feasible for a temporary five-call audio pilot, subject to approval.** The measured headroom is encouraging, but no memory percentile or LiveKit load test exists. This is not evidence that the host is safe for continuous production media.

### Proposed hard limits

Start with a smoke-test profile:

- CPU: 0.50 vCPU hard limit.
- Memory: 1 GiB hard limit.
- Swap: disabled for the media container.
- PIDs: 256 maximum.
- Log rotation: small bounded files, for example 10 MiB × 5 files.
- Media retention: disabled.
- Recording, video, transcription, SIP, egress and ingress: disabled.

If the smoke test passes, a five-call pilot may be tested at:

- CPU: 0.75 vCPU hard limit.
- Memory: 1.5 GiB hard limit.
- Maximum pilot duration: one controlled test window, not continuous production operation.

These limits are proposed controls, not measured LiveKit requirements. If the service reaches its limit or experiences OOM/restarts, stop the pilot rather than increasing limits on the production host.

### Production protection gates

Do not start the pilot unless all of these are true:

- A named operator and rollback owner are present.
- PMS, website and Stanzel health checks pass before the change.
- A pre-change Docker/container/configuration snapshot is recorded.
- Host CPU remains below 50% sustained and memory below 60% before starting.
- At least 10 GiB free disk remains after pulling the pinned image.
- SmartCall tokens and rooms are isolated to pilot users.
- No offline Front Desk or POS workflow imports or requires SmartCall.
- A stop/rollback command has been tested in staging or dry-run form.

## 3. Free compute options

### Oracle Cloud Always Free — strongest external free candidate

Oracle’s current Always Free allocation includes either one Ampere A1 VM with up to **2 OCPUs and 12 GiB RAM**, or two 1-OCPU instances, plus Always Free storage and up to **10 TB/month outbound transfer**. Oracle documents a VNIC with a public IP and up to 50 Mbps internet bandwidth for the AMD micro shape; the A1 allocation is the more useful candidate for SmartCall. [Oracle Always Free resources](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) [Oracle Cloud Free Tier](https://www.oracle.com/cloud/free/)

Advantages:

- No monthly compute charge while within Always Free limits.
- Public networking and UDP-capable VCN security controls.
- Docker-compatible Ubuntu/Oracle Linux options.
- 12 GiB RAM is more comfortable than the other free VM options.
- 10 TB outbound allowance is more than enough for a small audio pilot.

Limitations:

- A1 is ARM64; LiveKit’s official source build targets ARM64, but the exact pinned Docker image must be verified before use. [LiveKit official repository/build targets](https://github.com/livekit/livekit)
- Instances must be created in the tenancy’s home region.
- “Out of host capacity” can prevent creation for an extended period.
- Oracle may reclaim idle Always Free compute. Oracle’s documented idle criteria include low CPU/network utilization over a seven-day period; this is a real risk for an intermittent hotel pilot. [Oracle Always Free reclamation policy](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm)
- Card or debit-card verification is required, even though Always Free resources are not charged within limits. Temporary authorization holds may occur. [Oracle Free Tier FAQ](https://www.oracle.com/cloud/free/faq/)
- One account per person is permitted; creating duplicate accounts to bypass capacity or limits is not acceptable.

**Assessment:** Technically viable for staging or a pilot if the account already exists, the A1 shape is available, and ARM image validation passes. Not suitable as the sole reliability foundation for guest-critical production calling.

### AWS Free Tier / current AWS account

AWS now documents a six-month Free Plan for new accounts, with $100 sign-up credits and the possibility of another $100 in credits. Eligible instance types include `m7i-flex.large` and `c7i-flex.large` under the current new-account rules. [AWS EC2 Free Tier usage](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-free-tier-usage.html) [AWS Free Tier FAQ](https://aws.amazon.com/free/free-tier-faqs/)

This does **not** establish that LodgeCore’s existing AWS account has free credits or an eligible remaining period. The production account age, credit balance and account plan were not available from the instance role. The existing host is already running paid production workloads, so AWS Free Tier eligibility must not be assumed.

**Assessment:** No new free AWS VM should be created until the account owner verifies the remaining credit balance and billing guardrails. The existing EC2 pilot has $0 incremental compute cost, but it remains a shared-risk change.

### Google Cloud free tier

Google’s Always Free Compute Engine offer is one non-preemptible `e2-micro` per month in specific US regions, with 30 GB standard persistent disk and 1 GB outbound transfer. A billing account is required. [Google Cloud Free Tier](https://docs.cloud.google.com/free/docs/free-cloud-features)

Limitations for this use case:

- `e2-micro` is a very small shared VM and is not a realistic five-call LiveKit target without careful testing.
- The free VM is restricted to Oregon, Iowa or South Carolina, which is a poor network-location choice compared with Europe for Nigeria and Stockholm.
- In-use external IPv4 addresses are billed at $0.005/hour, so the public-IP requirement can create a non-zero charge. [Google Cloud VPC pricing](https://cloud.google.com/vpc/pricing)
- Only 1 GB/month outbound transfer is included, which can be exceeded quickly by TURN/media traffic.

**Assessment:** Not recommended for the SmartCall pilot under a strict ₦0 objective.

### LiveKit Cloud free plan

The official LiveKit repository currently describes a free LiveKit Cloud Build plan with no credit card requirement. This is a managed media service, not self-hosted Community Edition, and it is outside the requested self-hosted design. It could be a separate no-infrastructure-cost fallback for a proof of concept if management accepts a provider dependency. [LiveKit official repository](https://github.com/livekit/livekit)

## 4. Zero-cost architecture

### Preferred initial path: existing EC2, temporary pilot

```text
Existing LodgeCore EC2
  ├─ Existing PMS / website / Stanzel / Nginx
  └─ Approval-gated LiveKit pilot container
       ├─ CPU and memory cgroup limits
       ├─ Audio-only, no recording
       ├─ Separate pilot hostname and tokens
       └─ Temporary approved media firewall rules
```

The PMS issues short-lived LiveKit tokens. LiveKit carries only audio room/media traffic. LodgeCore remains authoritative for users, roles, department routing and operational records. Offline Desktop Front Desk and POS must not call LiveKit or depend on its availability.

The pilot still requires approved DNS/TLS and firewall work. “$0 infrastructure cost” does not mean “no operational change.” No such change was made during this audit.

### External free-tier path: Oracle A1

```text
LodgeCore PMS/API (existing EC2)
        |
        | HTTPS token issuance only
        v
OCI Always Free A1 VM
        ├─ LiveKit Community Edition, pinned ARM64 image
        ├─ TLS reverse proxy
        ├─ WebRTC UDP/TCP
        └─ optional TURN, only when required
```

This provides better failure isolation than the existing-EC2 option, but the account, region capacity, ARM image and idle-reclamation risks must be accepted.

## 5. Network and port requirements

LiveKit’s current self-hosting guidance identifies the following defaults:

- TLS/WSS entrypoint behind a reverse proxy.
- TCP 7881 for ICE/TCP fallback.
- UDP 50000–60000 for WebRTC media, or a smaller tested range.
- Optional UDP mux on 7882.
- TURN/TLS 5349 by default, or 443 when configured without a load balancer.

[LiveKit deployment guide](https://docs.livekit.io/transport/self-hosting/deployment/) [LiveKit ports and firewall](https://docs.livekit.io/transport/self-hosting/ports-firewall/)

For a zero-cost pilot:

- Do not expose LiveKit API port 7880 directly.
- Use a dedicated SmartCall hostname and trusted TLS.
- Open only the selected media/TURN ports on the approved host.
- Restrict SSH to the operator’s administration path.
- Test direct UDP first; enable TURN only if required.
- Track TURN percentage because relay traffic can multiply transfer.

## 6. Pilot capacity and bandwidth

The pilot target is five simultaneous two-way audio calls only. No video, recording, transcription, SIP or media processing is included.

Planning envelope:

- CPU: 0.5–0.75 vCPU.
- RAM: 1–1.5 GiB.
- Peak media traffic: approximately 2–4 Mbps for five calls, including overhead.
- Expected hotel usage: approximately 1.5 average active calls during an eight-hour service day.
- Estimated media transfer: approximately 65 GB/month before TURN multiplier; approximately 65–130 GB/month with TURN.

These are engineering estimates and must be measured. The initial pilot should stop automatically or be manually stopped if host CPU exceeds 60% sustained, host memory exceeds 70%, swap begins, application latency rises, or any LodgeCore health check fails.

## 7. Approval-gated deployment sequence

No steps below were executed.

1. Confirm whether the pilot will use the existing EC2 or an already-owned OCI account.
2. Confirm billing/free-tier status and set provider spend alerts where available.
3. Confirm the selected pinned LiveKit image supports the target architecture.
4. Create a staging/test hostname plan without touching production DNS yet.
5. Prepare a minimal Docker Compose definition with CPU, memory, PID and log limits.
6. Record all pre-change LodgeCore health checks and Docker container states.
7. Apply only the minimum approved TLS/DNS/firewall changes during a change window.
8. Run one test call, then two, then five; do not jump directly to five.
9. Run a 30-minute five-call test while monitoring host and application health.
10. Stop the pilot and remove temporary access if any acceptance gate fails.

## 8. Rollback procedure

Rollback must be possible without restarting the existing LodgeCore containers:

1. Revoke SmartCall pilot tokens and stop new room creation.
2. Stop the LiveKit container only.
3. Remove the temporary LiveKit container/network/configuration after preserving audit logs if required.
4. Remove the approved temporary DNS record and media firewall rules.
5. Restore the prior reverse-proxy/TLS configuration if it was changed.
6. Verify PMS, website, Stanzel, Nginx and deployment-runner health.
7. Confirm no offline Desktop Front Desk or POS behavior changed.
8. Record the reason, timestamps, metrics and any remaining image/configuration artifacts.

If the pilot runs on OCI, delete or stop only the pilot VM after preserving no sensitive media data. Do not delete the account or unrelated Always Free resources.

## 9. Security risks

- Shared EC2 pilot: LiveKit failure, UDP abuse or resource exhaustion can affect PMS.
- Oracle free tier: reclamation or regional capacity loss can make SmartCall unavailable.
- Free-tier public IP and firewall rules still expose a network service to the internet.
- Short-lived token issuance and room authorization must be enforced by LodgeCore.
- TURN must not be open as an unauthenticated relay.
- No secrets may be committed to the repository or embedded in the desktop application.
- No guest audio should be recorded during this pilot.

## 10. Conditions requiring paid infrastructure

Move to the dedicated paid VM from the Phase 2 proposal when any of the following occurs:

- More than five concurrent calls are required for normal operations.
- The pilot requires 24/7 availability or guest-critical SLA.
- CPU exceeds 60–70% sustained or memory exceeds 70% during normal traffic.
- TURN usage becomes frequent or transfer approaches the free allowance.
- Recording, video, transcription, SIP or enhanced audio processing is requested.
- Free-tier reclamation, account limits or regional capacity causes an operational incident.
- The organization cannot provide a tested rollback and monitoring owner for the shared EC2 option.

## Final recommendation

**Best zero-cost path:** a temporary, approval-gated five-call audio pilot on the existing EC2, using strict resource limits and no media retention. This avoids a new account, payment method and external free-tier availability risk, but must not become the permanent production architecture.

**Best external free option:** Oracle Cloud Always Free A1 with up to 2 OCPUs/12 GiB, public networking and 10 TB outbound, provided the account already exists, the home-region capacity is available, ARM64 LiveKit validation passes, and reclamation risk is accepted.

No purchase, provisioning, deployment, DNS change, firewall change or production modification is approved or has been performed.
