# LodgeCore Desktop release guide

This guide explains how to publish a LodgeCore Desktop release with a version tag and useful release notes.

## Release flow

The desktop release workflow runs when a tag matching `v*` is pushed. Every
release must have its own versioned release-note file before the tag is pushed:

```text
docs/releases/vMAJOR.MINOR.PATCH.md
```

The workflow validates this file and publishes it as the GitHub Release body.
This prevents releases from reusing stale notes or showing only a version number.

The release flow is:

1. Update the desktop version.
2. Write the matching versioned release note.
3. Review and test the code and release note.
4. Commit the code, version, and release note.
5. Create an annotated Git tag.
6. Push `main` and the tag.
7. GitHub Actions builds and signs the Windows MSIX.
8. GitHub Actions exports the public `LodgeCore.cer` certificate and includes it with the release assets.
9. GitHub Actions creates the GitHub release using the matching release note and uploads the MSIX assets.
10. The public downloads page reads the latest stable releases automatically.

The public downloads page is:

`https://lodgecore.zubplug.com.ng/downloads`

The release workflow generates the App Installer file with the Windows 10
compatible `2017/2` schema. It uses `HoursBetweenUpdateChecks` only; do not add
`ShowPrompt` or `UpdateBlocksActivation` unless the schema is deliberately
upgraded to `2021` and the minimum supported Windows version is reviewed.

## 1. Choose the next version

Use semantic versioning in the format:

```text
MAJOR.MINOR.PATCH
```

For a normal bug fix, increment the patch number. For example:

```text
1.2.61 -> 1.2.62
```

Never reuse an existing release tag. Check first:

```bash
git fetch --tags
git tag --sort=-version:refname | head -10
```

## 2. Update the desktop project version

Edit:

```text
apps/desktop/LodgeCore.Desktop/LodgeCore.Desktop.csproj
```

Update both values:

```xml
<ApplicationDisplayVersion>1.2.62</ApplicationDisplayVersion>
<ApplicationVersion>60</ApplicationVersion>
```

`ApplicationDisplayVersion` is the user-facing version. `ApplicationVersion` is the increasing numeric build version. Keep the build version increasing for every release.

The release workflow also derives the Windows package version from the Git tag. The tag and the project version must therefore describe the same release.

## 3. Create the release note

Copy the template and name it exactly after the tag you will push:

```bash
cp docs/releases/TEMPLATE.md docs/releases/v1.2.62.md
```

Replace the example text with the actual user-facing changes. Keep the three
required headings exactly as written:

```markdown
## Highlights

- The most important improvement for staff.

## Fixes

- The bug or operational problem fixed.

## Operational notes

- What staff should do after updating, if anything.
```

Rules:

- The filename must exactly match the tag, for example `v1.2.62.md` for tag `v1.2.62`.
- Write a new file for every release; never reuse a previous release note.
- Describe the product impact in plain language, not only commit hashes or ticket numbers.
- Do not include credentials, tokens, customer data, database details, or private signing material.
- The workflow adds the public certificate fingerprint automatically after the build.

## 4. Review and test before committing

Review the changed files:

```bash
git status --short
git diff --check
git diff
```

Run the checks available in the environment. For the desktop project, use:

```bash
dotnet build apps/desktop/LodgeCore.Desktop/LodgeCore.Desktop.csproj --no-restore
```

If the required SDK or workload is unavailable locally, record that limitation and allow the Windows GitHub Actions runner to perform the official build.

## 5. Commit the release

Stage only the files intended for the release:

```bash
git add apps/desktop/LodgeCore.Desktop/LodgeCore.Desktop.csproj docs/releases/v1.2.62.md <changed-files>
git commit -m "Release v1.2.62"
```

Use a descriptive commit message when the release has a specific focus, for example:

```bash
git commit -m "Release v1.2.62 guest search and sync fixes"
```

## 6. Create and push the version tag

Create an annotated tag pointing to the release commit:

```bash
git tag -a v1.2.62 -m "LodgeCore Desktop v1.2.62"
git push origin main
git push origin v1.2.62
```

Pushing the tag starts `.github/workflows/desktop-release.yml`. Do not manually upload an unsigned or locally rebuilt MSIX over the official release assets.

The MSIX cannot declaratively create a desktop shortcut during installation. LodgeCore creates or repairs `LodgeCore Front Desk.lnk` for the current Windows user when the packaged app first launches, using the stable `shell:AppsFolder` identity so future MSIX updates keep the shortcut working.

Verify the tag points to the expected commit:

```bash
git show -s --format='%h %D %s' v1.2.62
git status --short
```

## 7. Release-note quality check

The release body is now loaded automatically from `docs/releases/v1.2.62.md`.
Do not edit a different note and expect it to be published. Before pushing the
tag, confirm the exact file is present:

```bash
test -f docs/releases/v1.2.62.md
git diff --check
```

The release body must describe the product changes. Do not leave it as only
`v1.2.62`, and do not copy obsolete App Installer or automatic-update
instructions into it.

Use this structure when writing the versioned file:

```markdown
## Highlights

- Improved guest search so staff can type continuously without losing focus.
- Improved offline and cloud reconciliation for Front Desk operations.

## Fixes

- Fixed [short description of the bug].
- Fixed [short description of the bug].

## Operational notes

- In LodgeCore Desktop, click Update this terminal when the terminal is ready.
- Work completed on the terminal is protected, and normal synchronization continues after restart.
- If the in-app action is unavailable, close LodgeCore, open the Desktop MSIX, and click Update.
```

The release notes should focus on what changed for staff and operators. Do not include:

- Internal commit hashes as the only explanation.
- Private credentials, tokens, customer data, or database details.
- Old `.appinstaller` auto-update instructions when the release is distributed as a manual MSIX update.

The GitHub release is created by the workflow. After the workflow completes,
open the release in GitHub and verify that the matching note was published.
Only edit the release body if an urgent correction is needed; fix the versioned
file as well so the next release does not repeat the mistake.

## 7. Verify the published release

In GitHub, verify that the release contains:

- The expected tag, such as `v1.2.62`.
- `LodgeCore.Desktop_<version>_x86.msix`.
- The Windows App Runtime package when required by the build.
- A useful release-note body.

Then verify the public page:

```text
https://lodgecore.zubplug.com.ng/downloads
```

The page refreshes release data periodically. Confirm that:

- The new version is marked `Current`.
- The Desktop MSIX download is present.
- The checksum is displayed when GitHub provides one.
- The release log contains the new version.
- `Show release notes` displays the actual changelog rather than only the tag name.

## Release checklist

- [ ] Version is new and consistent in the project and tag.
- [ ] A new `docs/releases/vX.Y.Z.md` file exists and matches the tag exactly.
- [ ] Release notes contain `Highlights`, `Fixes`, and `Operational notes`.
- [ ] `git diff --check` passes.
- [ ] Intended files only are committed.
- [ ] Annotated tag was created.
- [ ] `main` and the version tag were pushed.
- [ ] GitHub Actions completed successfully.
- [ ] MSIX asset is present and signed.
- [ ] `LodgeCore.cer` is present and its SHA-256 fingerprint is shown in the release notes.
- [ ] Release body contains useful product notes.
- [ ] Public downloads page shows the new release.
- [ ] Manual installation steps are accurate.

## Temporary internal certificate trust

The release workflow keeps the private signing certificate and password in GitHub
Secrets. It publishes only the public `LodgeCore.cer` certificate. Do not share
the PFX file or its password.

Before installing the MSIX on an internal Windows device:

1. Download `LodgeCore.cer` from the same GitHub release as the MSIX.
2. Compare the certificate SHA-256 fingerprint with the value in the release notes.
3. Open the certificate, select **Install Certificate**, choose **Local Machine** if permitted, and place it in **Trusted People**.
4. Complete the certificate installation, then install or update the LodgeCore MSIX.

This is a temporary internal trust process. It is not a replacement for a
publicly trusted Microsoft code-signing certificate, and the certificate should
not be installed on unmanaged or unverified devices.
