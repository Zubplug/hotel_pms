import type { Metadata } from "next";
import Link from "next/link";

const githubReleasesApi = "https://api.github.com/repos/Zubplug/hotel_pms/releases?per_page=20";
const githubReleasesUrl = "https://github.com/Zubplug/hotel_pms/releases";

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
  releaseUrl: string;
  notes: string;
  msix?: ReleaseAsset;
  runtime?: ReleaseAsset;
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
  const version = release.tag_name.replace(/^v/i, "");

  return {
    version,
    appVersion: msix.name.match(/_(\d+\.\d+\.\d+\.\d+)_/)?.[1] || `${version}.0`,
    tag: release.tag_name,
    releasedAt: formatDate(release.published_at),
    releaseUrl: release.html_url,
    notes: release.body?.trim() || release.name || "Manual desktop release for LodgeCore PMS.",
    msix,
    runtime,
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
    <main className="downloads-page">
      <div className="downloads-shell">
        <header className="downloads-header">
          <Link href="/" className="downloads-brand" aria-label="LodgeCore home">
            <span className="downloads-brand-mark">L</span>
            <span><strong>LodgeCore</strong><small>Desktop PMS</small></span>
          </Link>
          <a href={githubReleasesUrl} target="_blank" rel="noreferrer" className="downloads-top-link">All releases ↗</a>
        </header>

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
            <a className="downloads-text-link" href={latest.releaseUrl} target="_blank" rel="noreferrer">View full release notes ↗</a>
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
            <a className="downloads-button downloads-button-secondary" href={githubReleasesUrl} target="_blank" rel="noreferrer">Check GitHub releases ↗</a>
          </section>
        )}

        <section className="downloads-guide" aria-labelledby="manual-update-title">
          <div>
            <p className="downloads-eyebrow">Release installation</p>
            <h2 id="manual-update-title">Install the latest release.</h2>
            <p className="downloads-muted">Download the current LodgeCore Desktop package and install it over your existing terminal. Do not uninstall LodgeCore first; installing the newer package preserves the terminal installation and local operational data.</p>
          </div>
          <ol className="downloads-steps">
            <li><b>01</b><span><strong>Close LodgeCore</strong><small>Finish or pause any active work on the terminal.</small></span></li>
            <li><b>02</b><span><strong>Download the Desktop MSIX</strong><small>Use the latest stable download above.</small></span></li>
            <li><b>03</b><span><strong>Open and install it</strong><small>Trust the LodgeCore certificate if Windows asks.</small></span></li>
            <li><b>04</b><span><strong>Reopen and synchronize</strong><small>Wait for sync to finish before serving guests.</small></span></li>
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
                  <div className="downloads-release-assets"><DownloadButton asset={release.msix} label="Desktop MSIX" /><DownloadButton asset={release.runtime} label="App Runtime" /><a className="downloads-release-link" href={release.releaseUrl} target="_blank" rel="noreferrer">Release details ↗</a></div>
                  <details className="downloads-notes"><summary>Show release notes</summary><p>{release.notes}</p></details>
                </div>
              </article>
            ))}
          </div> : <p className="downloads-history-empty">The release log is empty. Publish a stable GitHub release with a LodgeCore Desktop MSIX to populate it.</p>}
        </section>

        <footer className="downloads-footer"><Link href="/">← Back to LodgeCore</Link><span>Releases are read from GitHub every five minutes.</span><a href={githubReleasesUrl} target="_blank" rel="noreferrer">Open GitHub releases ↗</a></footer>
      </div>
    </main>
  );
}
