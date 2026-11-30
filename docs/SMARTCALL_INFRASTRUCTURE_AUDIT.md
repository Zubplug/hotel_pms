# LodgeCore SmartCall Infrastructure Capacity & Self-Hosted Media Audit

**Audit date:** 30 November 2026
**Scope:** Read-only assessment of the existing LodgeCore production host and the feasibility of self-hosting LiveKit for SmartCall audio.
**Reference property:** Stanzel Grand Resort

## 1. Executive summary

The LodgeCore production environment is running on a single AWS EC2 host in Stockholm. The host is not the previously assumed 1 GiB `t3.micro`; it is an `m7i-flex.large` with 2 vCPU and 8 GiB RAM. At the time of inspection it had substantial measured idle capacity: CPU was approximately 1–5.5% in the sampled six-hour CloudWatch window, host CPU idle was 97–99%, and disk usage was 34%.

That capacity is technically enough for a small audio-only LiveKit pilot. It is not sufficient evidence to place production real-time media on the same host permanently. The host already carries the PMS, guest website, Stanzel application, reverse proxy, deployment runner and other operational responsibilities. LiveKit also requires public UDP media exposure and certificate/TLS configuration that are not currently present in the inspected firewall state. A media incident, UDP flood, runaway TURN usage or LiveKit fault could therefore affect PMS availability.

**Final recommendation: DEDICATED MEDIA VM REQUIRED.**

The least expensive technically acceptable production design is a separate Linux VM, initially 4 vCPU/8 GiB RAM, with LiveKit isolated from LodgeCore application workloads. A smaller 2 vCPU/4 GiB VM could be considered only for a strictly limited 5-call pilot after load testing, without recording or transcoding. No infrastructure was provisioned or changed during this audit.

## 2. Evidence and limitations

Evidence was collected read-only from the production host, Docker, Linux resource tools, CloudWatch metrics available through the instance role, public HTTPS probes, and the repository/deployment configuration.

The following could not be verified from the available permissions:

- AWS security-group rule contents. The instance role is denied `ec2:DescribeInstances` and `ec2:DescribeSecurityGroups`.
- AWS account billing and the exact monthly EC2 charge. Cost Explorer returned no usable billing result from the instance role.
- Historical CPU, memory, disk-I/O and network percentiles beyond the sampled CloudWatch period.
- Managed Neon, Upstash, object-storage plan limits and current utilization.
- Actual peak SmartCall concurrency, call duration, codec configuration, TURN percentage, recording, transcription or noise-cancellation workload.
- A production LiveKit load test. No LiveKit service was installed or started.

The capacity numbers in this report are engineering planning estimates, not vendor guarantees.

## 3. Existing infrastructure inventory

### AWS EC2 host

| Item | Observed value |
|---|---|
| Instance | `i-0e34e6c7da01161d6` |
| Instance type | `m7i-flex.large` |
| Region / AZ | `eu-north-1` / `eu-north-1b` |
| Architecture | x86_64 |
| Public IPv4 | `13.63.250.157` |
| Private IPv4 | `172.31.35.44` |
| OS | Ubuntu 24.04.5 LTS |
| Kernel | `7.0.0-1014-aws` |
| CPU / memory | 2 vCPU / approximately 7.6 GiB usable RAM |
| Root storage | 29 GiB ext4 filesystem; 9.3 GiB used, 19 GiB free |
| Swap | 2 GiB; approximately 157 MiB used at inspection |
| VPC / subnet | `vpc-08f061c3625a852e1` / `subnet-024a79a94c2daf34f` |
| Security group | `sg-0719b2f052be9192b` (rules not readable with current role) |

AWS documents the `m7i-flex.large` as 2 vCPU and 8 GiB, with EBS-only storage and up to 12.5 Gbps network bandwidth; the inspected host matches that size. These are instance ceilings, not guaranteed application throughput. [AWS general-purpose instance specifications](https://aws.amazon.com/ec2/instance-types/general-purpose/)

### Running services and containers

The active containers were:

- Nginx reverse proxy, public ports 80/443.
- LodgeCore website, internal port 3000.
- LodgeCore PMS, internal port 3000.
- Stanzel application, internal port 3000.

The host also runs Docker/containerd, the GitHub Actions runner, SSH, fail2ban, SSM agent, chrony, cron, rsyslog and unattended upgrades. Active containers had no Docker health checks configured. Their point-in-time Docker memory usage was approximately 4 MiB, 58 MiB, 214 MiB and 42 MiB respectively; this is a snapshot and must not be interpreted as a workload ceiling.

The repository compose file contains PostgreSQL and Redis definitions, but no local PostgreSQL or Redis containers were running in the inspected stack. The active application containers use external Neon PostgreSQL and external Upstash Redis endpoints. Therefore the database and Redis should not be treated as local EC2 capacity, and their provider limits remain outside this audit.

### Current network and firewall state

Observed listening ports were TCP 22, 80 and 443, plus local/internal service ports. There were no UDP media listeners. UFW was active with default-deny incoming and only SSH, HTTP and HTTPS allowed inbound. AWS security-group rules could not be inspected because of IAM denial.

Nginx currently routes:

- `pms.zubplug.com.ng` to LodgeCore PMS.
- `lodgecore.zubplug.com.ng` to the public website.
- `stanzelgrandresort.org` to the Stanzel application.

TLS is already present for the current HTTPS services. This does not prove that a separate SmartCall media/TURN hostname or certificate is available.

## 4. Utilization findings

CloudWatch samples from the last six hours showed:

- CPU averages in the sampled points of approximately 1.0–5.5%.
- Status-check failures: zero in the sampled period.
- Network ingress samples ranging roughly from 0.9 MB to 36.7 MB per five minutes.
- Network egress samples ranging roughly from 2.0 MB to 5.5 MB per five minutes.
- Host sampling showed 97–99% CPU idle and 0–1% I/O wait.
- Load average at inspection was `0.25, 0.17, 0.06`.

These observations show headroom at that moment. They do not establish a safe production reserve because the host has only two vCPU, application traffic is variable, and memory pressure/percentiles were not available from CloudWatch. The recent container restart following deployment also means the Docker snapshot was taken shortly after a deployment event.

## 5. LiveKit requirements relevant to SmartCall

LiveKit self-hosting requires a domain, trusted CA-issued TLS, a public address, reverse-proxy or load-balancer handling, and cloud firewall rules for media traffic. The current LiveKit VM guide lists HTTPS/TURN-TLS, WebRTC TCP, TURN/UDP and the WebRTC UDP range as separate connectivity paths. [LiveKit VM deployment](https://docs.livekit.io/transport/self-hosting/vm/)

The current LiveKit port reference identifies:

- API/WebSocket service: internal 7880, normally placed behind TLS termination.
- WebRTC UDP: 50000–60000 by default, or a deliberately configured smaller range.
- WebRTC TCP fallback: 7881.
- Optional UDP mux: 7882.
- Optional TURN/TLS: 5349, or 443 when not using a load balancer and configured that way.

The exact ports must be chosen from the deployed LiveKit configuration and then opened only on the dedicated media host. [LiveKit ports and firewall reference](https://docs.livekit.io/transport/self-hosting/ports-firewall/) [LiveKit production deployment guide](https://docs.livekit.io/transport/self-hosting/deployment/)

For this audit, SmartCall is treated as two-way audio only, with no recording, video, transcoding, SIP, transcription or enhanced noise-cancellation workload. Adding any of those changes the sizing materially.

## 6. SmartCall capacity estimates

The following are conservative planning estimates for one LiveKit SFU handling audio-only two-party calls. They include operational headroom but are not benchmark results.

| Scenario | Concurrent calls | Planning CPU | Planning RAM | Peak media planning bandwidth | Continuous peak-equivalent transfer/month* |
|---|---:|---:|---:|---:|---:|
| Initial pilot | 5 | <0.5 vCPU | 0.5–1 GiB | 2–4 Mbps | ~0.65–1.3 TB |
| Moderate usage | 10 | 0.5–1 vCPU | 1–2 GiB | 4–8 Mbps | ~1.3–2.6 TB |
| Higher usage | 25 | 1–2 vCPU | 2–3 GiB | 10–20 Mbps | ~3.2–6.5 TB |
| Expansion | 50 | 2–3 vCPU | 3–5 GiB | 20–40 Mbps | ~6.5–13 TB |

\*The transfer column assumes the conservative peak estimate is sustained 24/7. Real hotel usage will normally be much lower; use measured call-hours and TURN usage for billing forecasts. TURN can materially increase transfer because media is relayed rather than directly exchanged.

At five calls, the current EC2 has enough measured idle CPU and RAM to run a controlled pilot in principle. At 25–50 calls, the host’s two-vCPU limit leaves too little protection for PMS traffic, deployments, Nginx and incident recovery. These estimates also exclude observability agents, backups, recording, media processing and an operational reserve.

## 7. Deployment options

### Option A — Reuse the existing EC2

**Technical result:** Possible for a tightly controlled audio-only pilot; not recommended as the permanent production design.

Advantages:

- No additional VM compute charge.
- Existing public IPv4, Docker and TLS/reverse-proxy experience.
- Measured current utilization is low.

Risks and required changes:

- LiveKit needs UDP and TCP media paths that are not currently exposed in UFW; AWS security-group rules are unverified.
- A media flood, TURN abuse, bad deployment or resource leak would share the failure domain with PMS production.
- Two vCPU is a narrow ceiling for 25–50 calls or future recording/transcription.
- Root disk has only about 19 GiB free; logs, images and media artifacts could consume it quickly.
- No current service health checks for the application containers were observed.
- Adding LiveKit would require firewall, DNS, TLS, Docker resource isolation, monitoring and rollback changes. None were made during this audit.

### Option B — Reuse existing LodgeCore application hosting

**Technical result:** Not a separate viable media platform based on the evidence.

All three public LodgeCore applications currently resolve through the EC2/Nginx deployment. Neon PostgreSQL and Upstash Redis are managed external services, not suitable locations for a LiveKit media server. No separate managed application-hosting plan with verified UDP, long-running Docker and persistent media support was identified.

Putting LiveKit in the existing web application containers would be an architectural and operational mistake: it would mix signaling/media lifecycle with the PMS web process and would not create failure isolation.

### Option C — Dedicated media VM

**Technical result:** Recommended.

Use a separate Ubuntu Server LTS VM with a public IPv4 address, SSD-backed storage, Docker, a dedicated SmartCall hostname, trusted TLS, restricted security-group rules and monitoring. The requested 4 vCPU/8 GiB baseline is appropriate for a conservative audio-only production starting point through the 50-call planning scenario, subject to load testing. Keep recording and other CPU-heavy features disabled until measured separately.

The dedicated host isolates:

- PMS availability from LiveKit crashes and media spikes.
- WebRTC UDP exposure from the PMS reverse proxy.
- SmartCall logs and upgrade cycles from LodgeCore deployments.
- SmartCall scaling from the offline desktop applications.

## 8. Cost comparison

Exact account costs were not accessible. The figures below are planning ranges, not AWS quotes. They exclude tax, support plans, domain registration and unusually high transfer/TURN usage. NGN conversion uses approximately **₦1,368/USD** for 30 November 2026 as a reference rate; actual settlement rates vary. [USD/NGN reference data](https://www.investing.com/currencies/usd-ngn-historical-data)

| Option | Incremental compute | Other likely monthly costs | Planning total |
|---|---:|---:|---:|
| Existing EC2, pilot only | $0 | Existing IPv4/storage already incurred; extra transfer/monitoring may apply | $0 incremental before transfer |
| Existing EC2 upgraded | Account-specific | Larger instance, extra EBS and IPv4/transfer | Must be quoted from AWS account |
| Dedicated 4 vCPU/8 GiB VM | roughly $130–$190 | $3–$10 IPv4/EBS, plus transfer and monitoring | roughly **$140–$220/mo** / **₦192k–₦301k/mo** |

AWS currently charges $0.005/hour for an in-use public IPv4 address, approximately $3.65 for a 30-day month. [AWS VPC public IPv4 pricing](https://aws.amazon.com/vpc/pricing/)

The existing-host option is cheaper only in direct infrastructure spend. It carries the highest shared-failure risk and is therefore not the cheapest technically acceptable production option. A 2 vCPU/4 GiB dedicated pilot host could lower the VM cost, but it should not be selected for the 25–50 call expansion target without measured load results.

## 9. Security and reliability assessment

Required controls before production implementation:

1. Separate media VM and separate SmartCall/TURN DNS names.
2. Restrict inbound ports to only the selected LiveKit API, WebRTC, TURN and administration paths.
3. Use trusted CA TLS; never ship self-signed certificates to clients.
4. Store LiveKit API keys/secrets outside source control and rotate them.
5. Enforce short-lived room tokens, room membership authorization and department-level routing in the LodgeCore API.
6. Rate-limit room creation and token issuance; prevent unauthenticated TURN relay abuse.
7. Monitor CPU, memory, UDP packet rate, bandwidth, room count, call failures, TURN percentage, disk and certificate expiry.
8. Keep media retention disabled unless there is a defined privacy, storage and retention policy.
9. Use staging and production LiveKit environments separately.
10. Confirm that SmartCall is an optional online service. Desktop Front Desk and POS must continue using their local SQLite/offline workflows without requiring LiveKit, DNS, Redis or the SmartCall API.

LiveKit’s own deployment guidance recommends separate production deployment considerations and explicitly calls out the complexity of UDP, public IP advertisement, TLS and TURN. [LiveKit self-hosting overview](https://docs.livekit.io/transport/self-hosting/)

## 10. Infrastructure limitations found

- Current EC2 security-group rules could not be read with the available IAM role.
- Current host firewall allows only SSH, HTTP and HTTPS; no LiveKit media ports are active.
- No UDP media listener exists today.
- The production host is a shared single failure domain for three applications, Nginx and deployment tooling.
- Root storage is only about 29 GiB total, with about 19 GiB free.
- Application containers have no health checks configured.
- Current AWS billing and exact instance price were not accessible.
- Neon, Upstash and object-storage plan limits were not available from the host without exposing secrets or using provider consoles.
- No concurrency/load test has been run.

## 11. Recommended architecture

Use the existing EC2 only for LodgeCore web/API workloads. Add SmartCall later on a separate media VM with:

```text
LodgeCore PMS/API (existing EC2)
        |
        | HTTPS token issuance / room authorization
        v
Dedicated LiveKit VM (public media endpoint)
        |-- TLS/WebSocket signaling
        |-- WebRTC UDP/TCP media
        |-- TURN only when direct connectivity fails
        v
Guest and staff SmartCall clients
```

The PMS should issue short-lived LiveKit tokens and retain authorization/business state. LiveKit should carry media and room state, not replace PMS accounting, offline synchronization, front-desk operations or POS workflows.

## 12. Implementation prerequisites, not performed

- Confirm peak calls, average call duration, expected daily call-hours and whether recording/transcription is required.
- Obtain AWS console access for security-group inspection, exact pricing, EBS details, billing and CloudWatch percentiles.
- Choose a dedicated VM and region near the existing user base.
- Define DNS/TLS names and certificate ownership.
- Define the exact LiveKit port range and TURN policy.
- Create staging load tests for 5, 10, 25 and 50 concurrent audio calls.
- Establish alerts, backup/restore, upgrade and rollback procedures.
- Approve security-group, DNS and deployment changes separately before implementation.

## Final decision

**DEDICATED MEDIA VM REQUIRED.**

The current EC2 has enough observed spare capacity for a carefully bounded pilot, but it is not a safe shared production home for real-time media. A separate 4 vCPU/8 GiB media VM is the lowest-risk professional baseline for the stated 5–50 call roadmap. If management wants only a five-call proof of concept, a separate 2 vCPU/4 GiB VM can be evaluated after load testing; that is a pilot exception, not a replacement for production isolation.
