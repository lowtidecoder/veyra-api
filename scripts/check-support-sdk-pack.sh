#!/usr/bin/env bash
# Validate the locally packed SDK; never publishes or modifies published archives.
set -euo pipefail

repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT
version="$(node -p 'require(process.argv[1]).version' "$repo/sdk/package.json")"
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
archive="$scratch/lowtidecoder-veyra-support-$version.tgz"
cd "$repo"
npm pack ./sdk --ignore-scripts --pack-destination "$scratch"
test -f "$archive"

# Refuse accidental inclusion of test fixtures, configuration or other files,
# and compare every published file to the reviewed checkout byte-for-byte.
expected=(CHANGELOG.md LICENSE README.md index.cjs index.d.cts index.d.mts index.mjs package.json)
diff -u <(printf 'package/%s\n' "${expected[@]}" | LC_ALL=C sort) <(tar -tzf "$archive" | LC_ALL=C sort)
for file in "${expected[@]}"; do
  tar -xOf "$archive" "package/$file" | cmp - "$repo/sdk/$file"
done

node -e '
  const p = require(process.argv[1]);
  if (p.name !== "@lowtidecoder/veyra-support" || p.private ||
      p.repository?.url !== "git+https://github.com/lowtidecoder/veyra-api.git" ||
      p.publishConfig?.registry || Object.keys(p.dependencies ?? {}).length ||
      Object.keys(p.optionalDependencies ?? {}).length || Object.keys(p.peerDependencies ?? {}).length ||
      p.exports?.["."]?.import?.types !== "./index.d.mts" ||
      p.exports?.["."]?.require?.types !== "./index.d.cts") process.exit(1);
' "$repo/sdk/package.json"

mkdir "$scratch/consumer"
cd "$scratch/consumer"
printf '{"name":"veyra-sdk-pack-check","private":true}\n' > package.json
npm install --ignore-scripts --no-audit --no-fund --offline --no-package-lock "$archive"
# Run the complete SDK behavior suite against the installed tarball, not self-imports from the SDK source tree.
cp "$repo/sdk/test/client.test.mjs" .
node --test client.test.mjs
printf 'Verified local archive SHA-256: '
sha256sum "$archive" | cut -d' ' -f1
printf 'Verified local archive integrity: sha512-'
openssl dgst -sha512 -binary "$archive" | openssl base64 -A
printf '\n'
