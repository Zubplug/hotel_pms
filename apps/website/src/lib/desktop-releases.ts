export const DESKTOP_UPDATE_BASE_URL = "https://pms.zubplug.com.ng/api/desktop-update";
const GITHUB_RELEASES_API = "https://api.github.com/repos/Zubplug/hotel_pms/releases?per_page=20";

export type ReleaseAsset = {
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

export type DesktopRelease = {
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

export function formatReleaseBytes(value?: number) {
  if (!value) return "Size listed on GitHub";
  return `${(value / 1024 / 1024).toFixed(1)} MB`;
}

export function releaseAssetChecksum(asset?: ReleaseAsset) {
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

export function summarizeReleaseNotes(notes: string) {
  const line = notes
    .split("\n")
    .map((value) => value.trim())
    .find((value) => value && !/^#{1,6}\s+/.test(value));

  return (line || "Desktop release for LodgeCore PMS.")
    .replace(/^[-*]\s+/, "")
    .replace(/\*\*/g, "")
    .slice(0, 260);
}

function releaseFromGithub(release: GithubRelease): DesktopRelease | null {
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

export async function getDesktopReleases(): Promise<DesktopRelease[]> {
  try {
    const response = await fetch(GITHUB_RELEASES_API, {
      headers: { Accept: "application/vnd.github+json" },
      next: { revalidate: 300 },
    });
    if (!response.ok) throw new Error(`GitHub returned ${response.status}`);

    const releases = (await response.json()) as GithubRelease[];
    return releases
      .filter((release) => !release.draft && !release.prerelease)
      .map(releaseFromGithub)
      .filter((release): release is DesktopRelease => Boolean(release));
  } catch (error) {
    console.warn("[DesktopReleases] GitHub releases unavailable; returning empty list.", error);
    return [];
  }
}
