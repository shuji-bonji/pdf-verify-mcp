# Security Policy

## Reporting a vulnerability

Please report vulnerabilities privately, either through
[GitHub Security Advisories](https://github.com/shuji-bonji/pdf-verify-mcp/security/advisories/new)
or by e-mail to the address on the maintainer's GitHub profile. Do not open a public issue.

Include the version, how the server is started (stdio, or exposed over HTTP through a gateway),
and the steps or a proof of concept. You will get an acknowledgement within a few days, and the
details stay private until a fixed version is published.

## Supported versions

Only the latest published version receives security fixes. Clients started with
`npx -y @shuji-bonji/pdf-verify-mcp` (without `@latest`) can keep running an older cached
version; use `@latest` or pin the fixed version.

## Scope and deployment notes

- This server speaks stdio only and has no authentication. If you expose it over HTTP, put
  authentication in front of it.
- The tools are called by an LLM, whose arguments can be steered by the documents it reads.
  Since 0.36.0, values that decide locations and trust are not tool arguments:
  - `file_path` is read only inside the input folders (`PDF_INPUT_DIRS` or `inputDirs`) and the
    output folder (`PDF_OUTPUT_DIR` or `outputDir`), set in the environment or in
    `~/.config/pdf-agent-stack/config.json` (at least one is required). A relative `file_path` is
    looked up only in those folders.
  - Trust anchors and trusted OCSP responders come from `PDF_VERIFY_TRUST_ANCHORS` /
    `PDF_VERIFY_TRUSTED_OCSP_RESPONDERS` or `trustAnchors` / `trustedOcspResponders` in the same
    file.
  - `check_revocation: "online"` connects only to public addresses; allow hosts on your own
    network explicitly with `PDF_VERIFY_PRIVATE_HOSTS` or `privateHosts`.
  See the README section "Readable folders and startup settings".
