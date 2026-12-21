#!/usr/bin/env bash
set -euo pipefail

archive="${1:?pass path to the SDK archive}"
archive=$(realpath "$archive")
expected='uMXW959bbEw1aH7/f04Q1dmFLkrXlL2NI6JkqH/g9X13TdOJ/+JfQrGhiOBU6Ofitd7wwBQDYBZh1t/n2skx8w=='
actual=$(openssl dgst -sha512 -binary "$archive" | openssl base64 -A)
[[ "$actual" == "$expected" ]] || { echo 'The tarball does not match npm version 1.0.0.' >&2; exit 1; }

tar -xzf "$archive" -O package/package.json | node -e '
  const p = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
  if (p.name !== "@lowtidecoder/veyra-support" || p.version !== "1.0.0" ||
      p.repository?.url !== "git+https://github.com/lowtidecoder/veyra-api.git" ||
      p.publishConfig?.registry || Object.keys(p.dependencies ?? {}).length) process.exit(1);
'
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
cd "$scratch"
printf '{"name":"veyra-sdk-mirror-check","private":true}\n' > package.json
npm install --ignore-scripts --no-audit --no-fund --offline --no-package-lock "$archive"
node -e 'if (typeof require("@lowtidecoder/veyra-support").createSupportClient !== "function") process.exit(1)'
node --input-type=module -e 'import {createSupportClient} from "@lowtidecoder/veyra-support"; if (typeof createSupportClient !== "function") process.exit(1)'
