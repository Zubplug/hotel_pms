import type { Metadata } from "next";
import { PublicFooter, PublicHeader } from "@/components/public-shell";

const githubReleasesApi = "https://api.github.com/repos/Zubplug/hotel_pms/releases?per_page=20";
const desktopUpdateBaseUrl = "https://pms.zubplug.com.ng/api/desktop-update";

type ReleaseAsset = {
  name: string;
  browser_download_url: string;
  size?: number;
  digest?: string | null;
};

type GithubRelease = {
  tag_name: string;
  name?: string | null;
  html_url: string;
  published_at: string;
  body?: string | null;
  draft?: boolean;
  prerelease?: boolean;
  assets: ReleaseAsset[];
};

type DownloadRelease = {
  version: string;
  appVersion: string;
  tag: string;
  releasedAt: string;
  notes: string;
  msix?: ReleaseAsset;
  runtime?: ReleaseAsset;
  appinstaller?: ReleaseAsset;
  certificate?: ReleaseAsset;
};

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-US", { dateStyle: "medium" }).format(new Date(value));
}

function formatBytes(value?: number) {
  if (!value) return "Size listed on GitHub";
  return `${(value / 1024 / 1024).toFixed(1)} MB`;
}

function checksum(asset?: ReleaseAsset) {
  return asset?.digest?.replace(/^sha256:/i, "") || "Checksum listed on the GitHub release";
}

function cleanReleaseNotes(body?: string | null, releaseName?: string | null) {
  const lines = (body || "").split("\n");
  const visible: string[] = [];
  let hiddenSection = false;

  for (const line of lines) {
    const heading = line.match(/^##\s+(.+)$/)?.[1]?.trim().toLowerCase();
    if (heading) {
      hiddenSection = heading === "installation" || heading.startsWith("full changelog");
      if (!hiddenSection) visible.push(line);
      continue;
    }
    if (hiddenSection || /^\*\*Full Changelog\*\*:/i.test(line.trim())) continue;
    visible.push(line);
  }

  return visible.join("\n").trim() || releaseName?.trim() || "Desktop release for LodgeCore PMS.";
}

function releaseFromGithub(release: GithubRelease): DownloadRelease | null {
  const msix = release.assets.find((asset) => {
    const name = asset.name.toLowerCase();
    return name.endsWith(".msix") && name.includes("lodgecore.desktop");
  });
  if (!msix) return null;

  const runtime = release.assets.find((asset) => {
    const name = asset.name.toLowerCase();
    return name.endsWith(".msix") && name.includes("windowsappruntime");
  });
  const appinstaller = release.assets.find((asset) => asset.name.toLowerCase() === "lodgecore.appinstaller");
  const certificate = release.assets.find((asset) => asset.name.toLowerCase() === "lodgecore.cer");
  const version = release.tag_name.replace(/^v/i, "");

  return {
    version,
    appVersion: msix.name.match(/_(\d+\.\d+\.\d+\.\d+)_/)?.[1] || `${version}.0`,
    tag: release.tag_name,
    releasedAt: formatDate(release.published_at),
    notes: cleanReleaseNotes(release.body, release.name),
    msix,
    runtime,
    appinstaller,
    certificate,
  };
}

async function getReleases(): Promise<DownloadRelease[]> {
  try {
    const response = await fetch(githubReleasesApi, {
      headers: { Accept: "application/vnd.github+json" },
      next: { revalidate: 300 },
    });
    if (!response.ok) throw new Error(`GitHub returned ${response.status}`);

    const releases = (await response.json()) as GithubRelease[];
    const mapped = releases
      .filter((release) => !release.draft && !release.prerelease)
      .map(releaseFromGithub)
      .filter((release): release is DownloadRelease => Boolean(release));

    return mapped;
  } catch (error) {
    console.warn("[Downloads] GitHub releases unavailable; showing the empty state.", error);
    return [];
  }
}

export const metadata: Metadata = {
  title: "LodgeCore Desktop releases",
  description: "Download LodgeCore Desktop releases and manually update Windows terminals.",
};

function DownloadButton({ asset, label }: { asset?: ReleaseAsset; label: string }) {
  if (!asset) return <span className="downloads-disabled">Not included in this release</span>;
  return (
    <a className="downloads-button downloads-button-secondary" href={asset.browser_download_url}>
      <span>{label}</span><span aria-hidden="true">↓</span>
    </a>
  );
}

export default async function DownloadsPage() {
  const releases = await getReleases();
  const latest = releases[0];

  return (
    <main className="site-shell">
      <PublicHeader />
      <div className="downloads-page">
      <div className="downloads-shell">
        <section className="downloads-intro">
          <p className="downloads-eyebrow"><span>●</span> Desktop release center</p>
          <h1>Keep every terminal<br /><em>up to date.</em></h1>
          <p className="downloads-lede">Download the latest signed LodgeCore Desktop release, install it on your Windows terminal, and continue operating with your existing property data.</p>
        </section>

        {latest ? <section className="downloads-latest" aria-labelledby="latest-release-title">
          <div className="downloads-latest-main">
            <div className="downloads-release-meta"><span className="downloads-badge">Latest stable</span><span>{latest.releasedAt}</span></div>
            <h2 id="latest-release-title">LodgeCore Desktop <strong>{latest.version}</strong></h2>
            <p>{latest.notes.split("\n").filter(Boolean)[0].slice(0, 220)}</p>
            {latest.msix ? (
              <a className="downloads-button downloads-button-primary" href={latest.msix.browser_download_url}>
                <span>Download Desktop MSIX</span><span aria-hidden="true">↓</span>
              </a>
            ) : null}
          </div>
          <div className="downloads-latest-side">
            <div className="downloads-side-label">Release package</div>
            <div className="downloads-package"><span className="downloads-file-icon">MS</span><span><strong>{latest.msix?.name || "Desktop MSIX"}</strong><small>{formatBytes(latest.msix?.size)} · Windows x86</small></span></div>
            <div className="downloads-checksum"><span>SHA-256</span><code>{checksum(latest.msix)}</code></div>
          </div>
        </section> : (
          <section className="downloads-empty" aria-live="polite">
            <span className="downloads-empty-icon">—</span>
            <div><h2>No desktop release is available yet.</h2><p>When a stable LodgeCore Desktop release is published, its MSIX package and release notes will appear here automatically.</p></div>
            <span className="downloads-empty-status">Waiting for the next stable release</span>
          </section>
        )}

        <section className="downloads-new-install" aria-labelledby="new-install-title">
          <div className="downloads-new-install-copy">
            <p className="downloads-eyebrow"><span>✦</span> First-time setup</p>
            <h2 id="new-install-title">New installation</h2>
            <p className="downloads-muted">Use these two files when LodgeCore is being installed on a Windows computer for the first time. The certificate establishes trust for the internal signed package; the App Installer then installs LodgeCore and keeps the terminal ready for future updates.</p>
            <div className="downloads-trust-note"><strong>Internal device trust</strong><span>Only install the certificate on approved LodgeCore workstations. Verify this SHA-256 fingerprint before trusting it.</span>{latest?.certificate ? <code>{checksum(latest.certificate)}</code> : null}</div>
          </div>
          <div className="downloads-new-install-assets">
            <div className="downloads-install-asset">
              <div className="downloads-install-icon downloads-install-icon-certificate">CER</div>
              <div className="downloads-install-detail"><strong>LodgeCore.cer</strong><span>Signing certificate · {latest ? `Release ${latest.version}` : "Latest release"}</span></div>
              {latest?.certificate ? <a className="downloads-button downloads-button-secondary" href={`${desktopUpdateBaseUrl}/LodgeCore.cer`}>Download certificate <span aria-hidden="true">↓</span></a> : <span className="downloads-disabled">Not available</span>}
            </div>
            <div className="downloads-install-asset">
              <div className="downloads-install-icon downloads-install-icon-installer">APP</div>
              <div className="downloads-install-detail"><strong>LodgeCore.appinstaller</strong><span>Guided installation and future update feed</span></div>
              {latest?.appinstaller ? <a className="downloads-button downloads-button-primary" href={`${desktopUpdateBaseUrl}/LodgeCore.appinstaller`}>Open App Installer <span aria-hidden="true">↗</span></a> : <span className="downloads-disabled">Not available</span>}
            </div>
          </div>
          <ol className="downloads-new-install-steps">
            <li><b>01</b><span><strong>Download both files</strong><small>Save LodgeCore.cer and LodgeCore.appinstaller to the Windows computer.</small></span></li>
            <li><b>02</b><span><strong>Install the certificate</strong><small>Open LodgeCore.cer, choose Install Certificate, select Local Machine if permitted, and place it in Trusted People.</small></span></li>
            <li><b>03</b><span><strong>Open the App Installer</strong><small>Open LodgeCore.appinstaller and choose Install. Do not rename or edit the file.</small></span></li>
            <li><b>04</b><span><strong>Launch and synchronize</strong><small>Open LodgeCore after installation and allow the initial synchronization to finish before operating.</small></span></li>
          </ol>
        </section>

        <section className="downloads-guide" aria-labelledby="manual-update-title">
          <div>
            <p className="downloads-eyebrow">Release installation</p>
            <h2 id="manual-update-title">Install the latest release.</h2>
            <p className="downloads-muted">Download the current LodgeCore Desktop package and update your existing terminal. Do not uninstall LodgeCore first; installing the newer package preserves the terminal installation and local operational data.</p>
          </div>
          <ol className="downloads-steps">
            <li><b>01</b><span><strong>Close LodgeCore</strong><small>Finish or pause any active work before updating.</small></span></li>
            <li><b>02</b><span><strong>Download the Desktop MSIX</strong><small>Use the latest release download above.</small></span></li>
            <li><b>03</b><span><strong>Open the update</strong><small>Open the downloaded package and click <em>Update</em>. Trust the LodgeCore certificate if Windows asks.</small></span></li>
            <li><b>04</b><span><strong>Finish and reopen LodgeCore</strong><small>When installation completes, open LodgeCore. If it opens automatically, wait for synchronization to finish before serving guests.</small></span></li>
          </ol>
        </section>

        <section className="downloads-history" aria-labelledby="release-history-title">
          <div className="downloads-section-heading"><div><p className="downloads-eyebrow">Version history</p><h2 id="release-history-title">Release log</h2></div><span>{releases.length} stable release{releases.length === 1 ? "" : "s"}</span></div>
          {releases.length ? <div className="downloads-release-list">
            {releases.map((release, index) => (
              <article className="downloads-release-row" key={release.tag}>
                <div className="downloads-release-number">{String(index + 1).padStart(2, "0")}</div>
                <div className="downloads-release-content">
                  <div className="downloads-release-title"><h3>{release.version}</h3>{index === 0 ? <span className="downloads-current">Current</span> : null}<span>{release.releasedAt}</span></div>
                  <p>{release.notes.split("\n").filter(Boolean)[0].slice(0, 260)}</p>
                  <div className="downloads-release-assets"><DownloadButton asset={release.msix} label="Desktop MSIX" /><DownloadButton asset={release.runtime} label="App Runtime" /></div>
                  <details className="downloads-notes"><summary>Show release notes</summary><p>{release.notes}</p></details>
                </div>
              </article>
            ))}
          </div> : <p className="downloads-history-empty">The release log is empty. Publish a stable GitHub release with a LodgeCore Desktop MSIX to populate it.</p>}
        </section>

      </div>
      </div>
      <PublicFooter />
    </main>
  );
}
