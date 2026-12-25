# Security

Do not include cookies, private calendar URLs, access tokens, browser profiles or browsing history in public issues or test fixtures.

For a vulnerability involving local control, credential handling or browser isolation, use the repository's private vulnerability reporting feature when available. Include a minimal reproduction with synthetic data, the Gesus version, OS and CPU architecture. Avoid disclosing a working exploit in a public issue before maintainers can assess it.

Gesus embeds CEF. A successful build does not establish compatibility with every Chrome feature or extension. Dependency updates and browser isolation regressions require native verification. Release checksums cover file integrity. GitHub attestations describe build provenance. They do not replace platform code signing.
