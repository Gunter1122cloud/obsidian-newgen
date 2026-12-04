"""One-off source-only rebrand for the independence draft. No server files touched."""
import pathlib
import re
import subprocess

ROOT = pathlib.Path(".")
files = subprocess.check_output(["git", "ls-files", "-z"]).decode().split(chr(0))
skip = {
    "LICENSE", "THIRD_PARTY_NOTICES.md", "README.md", "CHANGELOG.md",
    "package.json", "package-lock.json", "scripts/independence-refactor.py",
    "brand/_build-icons.cjs", "brand/README.md",
    "src/main/profile-directory-compat.ts", "tests/unit/profile-directory-compat.test.ts",
}
suffixes = {".ts", ".tsx", ".js", ".cjs", ".mjs", ".json", ".yml", ".yaml", ".md", ".mdx", ".css", ".html", ".ini", ".astro", ".py", ".toml"}
renames = {
    "yark-owned-ini-keys": "newgen-owned-ini-keys",
    "yark-community": "newgen-community",
    "yark-update-operator-toast": "newgen-update-operator-toast",
    "yarkUpdate": "newGenUpdate",
    "yarkOwned": "newGenOwned",
    "yarkManaged": "newGenManaged",
    "yarkClusterArgs": "newGenClusterArgs",
    "yarkModsArg": "newGenModsArg",
    "yarkPassiveModsArg": "newGenPassiveModsArg",
    "yarkPortArg": "newGenPortArg",
    "yarkWinLiveMaxPlayersArg": "newGenWinLiveMaxPlayersArg",
    "yarkEngram": "newGenEngram",
    "yarkLoot": "newGenLoot",
    "yark-profile-sync": "newgen-profile-sync",
    "yark-ase-legacy": "newgen-ase-legacy",
    "yark-cluster-": "newgen-cluster-",
    "yark-desktop": "newgen-desktop",
    "yark-logo.png": "newgen-logo.png",
    "yark-icon.png": "newgen-icon.png",
    "yark-logo-": "newgen-logo-",
    "data-yark-": "data-newgen-",
    "data-settings-yark-": "data-settings-newgen-",
    "settings-yark-updates": "settings-newgen-updates",
    "yark-update-nudge": "newgen-update-nudge",
    "yark-update-operator": "newgen-update-operator",
    "app:open-yark-release-notes": "app:open-newgen-release-notes",
    "app:set-os-notify-yark-update": "app:set-os-notify-newgen-update",
    "yark:hosted-resources-": "newgen:hosted-resources-",
    "--yark-": "--newgen-",
    "yark-glow-soft": "newgen-glow-soft",
    "[yark]": "[newgen]",
    "copy-yark-splash-assets": "copy-newgen-splash-assets",
    "yark-renderer-bundle-report": "newgen-renderer-bundle-report",
    "yark-server-manager/1.0": "obsidian-newgen/1.0",
    "__yarkIpLookupCount": "__newgenIpLookupCount",
    "__yarkJoinCopies": "__newgenJoinCopies",
    "__yark_create_hosted_resource__": "__newgen_create_hosted_resource__",
    "__yark_custom_map__": "__newgen_custom_map__",
    "__yark_search_maps__": "__newgen_search_maps__",
    "yark-docs-brand": "newgen-docs-brand",
    "yark-site-link": "newgen-site-link",
}
for name in files:
    if not name or name in skip or name.startswith(".github/workflows/"):
        continue
    path = pathlib.Path(name)
    if path.suffix not in suffixes and name != ".env.example":
        continue
    if path.name.lower() in {"license", "license.md", "third_party_notices.md", "copyright", "notice", "notice.md"}:
        continue
    try:
        old = path.read_bytes().decode("utf-8")
    except (OSError, UnicodeDecodeError):
        continue
    # Retain copyright/attribution lines and historical license notices verbatim.
    lines = []
    for line in old.splitlines(keepends=True):
        if re.search(r"copyright|SPDX-License-Identifier|©|original authorship", line, re.I):
            lines.append(line)
            continue
        if name == "src/shared/settings/changelog.ts":
            line = line.replace("getyark.com serves", "The original public site serves").replace("Windows publisher/author shows gabomarin26", "the original Windows publisher metadata is displayed").replace("Public site serves at https://getyark.com", "The original public site")
        # Preserve the denylist and its regression fixtures; these are not active destinations.
        if name not in {"src/shared/mods/curseforge-proxy-url.ts", "tests/unit/curseforge-direct.test.ts", "tests/release-downloads.test.ts"}:
            line = re.sub(r"\[([^\]\n]+)\]\(https://github\.com/gabomarin/yark/issues/\d+[^)]*\)", r"\1 (upstream history)", line)
            line = line.replace("https://github.com/gabomarin/yark", "https://github.com/Gunter1122cloud/obsidian-newgen")
            line = line.replace("https://api.github.com/repos/gabomarin/yark", "https://api.github.com/repos/Gunter1122cloud/obsidian-newgen")
            line = line.replace("https://getyark.com", "https://gunter1122cloud.github.io/obsidian-newgen")
            line = line.replace("https://discord.gg/DQ8nes63w7", "https://discord.gg/zrrNaCc9Y")
        line = line.replace("YARK-server-manager-Setup-", "Obsidian-NewGen-Setup-")
        line = line.replace("YARK-server-manager", "Obsidian-NewGen")
        line = line.replace("YARK_", "NEWGEN_")
        line = line.replace("Yark", "NewGen")
        if name == "src/shared/settings/changelog.ts":
            line = re.sub(r"\bYARK\b", "the manager", line)
        else:
            line = re.sub(r"\bYARK\b", "NewGen", line)
        for before, after in renames.items():
            line = line.replace(before, after)
        if name.startswith("workers/curseforge-proxy/") or name == "docs/curseforge-proxy.md":
            line = line.replace("yark-curseforge-proxy", "newgen-curseforge-proxy")
        lines.append(line)
    new = "".join(lines)
    # The DB key is an established persisted setting; change the API symbol, not the on-disk key.
    if name == "src/shared/settings/desktop-shell.ts":
        new = new.replace('NEWGEN_UPDATE_SETTING_KEY = "osNotifyNewGenUpdate"', 'NEWGEN_UPDATE_SETTING_KEY = "osNotifyYarkUpdate"')
    # Preserve old isolation flags so an old development command never opens the production DB.
    if name == "src/main/index.ts":
        new = new.replace('process.env["NEWGEN_E2E_USER_DATA"]?.trim()', '(process.env["NEWGEN_E2E_USER_DATA"] ?? process.env["YARK_E2E_USER_DATA"])?.trim()')
    if name == "src/shared/settings/os-notification-events.ts":
        new = new.replace('env["NEWGEN_E2E_USER_DATA"] ?? ""', 'env["NEWGEN_E2E_USER_DATA"] ?? env["YARK_E2E_USER_DATA"] ?? ""')
        new = new.replace('parseStoredBoolean(env["NEWGEN_E2E_FULL_UI"], false)', 'parseStoredBoolean(env["NEWGEN_E2E_FULL_UI"] ?? env["YARK_E2E_FULL_UI"], false)')
    if new != old:
        path.write_bytes(new.encode("utf-8"))

# Keep older on-disk database filenames, localStorage keys, loader parking suffixes,
# recovery snapshots, and pending staging directories intact. Rename only source paths.
for name in files:
    if not name or not name.startswith(("src/", "tests/")):
        continue
    if name.endswith((".png", ".ico")):
        continue
    dest = name.replace("Yark", "NewGen")
    for before, after in renames.items():
        dest = dest.replace(before, after)
    if dest != name:
        pathlib.Path(dest).parent.mkdir(parents=True, exist_ok=True)
        subprocess.check_call(["git", "mv", "--", name, dest])
