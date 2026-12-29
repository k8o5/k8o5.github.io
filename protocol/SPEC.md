# K8O5 Portable Agent Context Protocol

Status: v1 experimental reference profile (29 December 2026). This is a proposed open interchange format and local demonstration, not an internet standard, security-audited product, or currently operating federation. Capitalized requirements below specify target conformance for independent implementers; they are not claims that untested features or external enforcement exist.

## 1. Architectural boundary

The owner chooses context, keeps a portable encrypted vault, and manually hands selected context to another compatible client or agent. The local browser client can create signed, time-bound permission statements and simulate policy decisions. Provider descriptions are capability declarations, not credentials, evidence of certification, or proof of enforcement.

There are three distinct data paths: encrypted recovery export; intentionally plaintext, user-selected context/handoff; and local signed policy objects. Do not mix them. A recipient receiving plaintext can copy it; revocation cannot recall copies. Remote agent imports, provider discovery, mutual authentication, real permission enforcement and network federation are not part of this release.

## 2. Interchange and bounded parsing

Use JSON encoded in UTF-8 ([RFC 8259](https://www.rfc-editor.org/rfc/rfc8259.html)). Treat text, imported tags, source strings and provider descriptions as data, never executable code or trusted agent instructions. Do not use eval or inject imported strings as HTML. No hidden network request should follow from an import. Implementations MUST reject unsupported schemas, malformed structures, invalid types, and excessive payloads before any destructive state change. Readers SHOULD reject duplicate keys and malformed Unicode where their parser supports it; v1 writers MUST emit unique keys. A JSON parser may collapse duplicate members, so signatures are over validated record data, not original file text.

### 2.1 Encrypted vault envelope

Exact v1 top-level fields:

```json
{
  "schema": "k8o5.protocol.envelope.v1",
  "kdf": { "name": "PBKDF2", "hash": "SHA-256", "iterations": 600000, "salt": "<base64url 16 bytes>" },
  "cipher": { "name": "AES-GCM", "iv": "<base64url 12 bytes>", "tagLength": 128 },
  "ciphertext": "<base64url ciphertext followed by authentication tag>"
}
```

Angle-bracket strings above are placeholders, not a valid test vector. Encoding is the URL-safe unpadded base64 alphabet; v1 emits canonical binary values. Key derivation is PBKDF2-HMAC-SHA-256 (600,000 iterations) over UTF-8 encoded passphrase bytes and a cryptographically random 16-byte salt, producing an AES-256-GCM key. Fresh independent 96-bit random IV for each seal. Ciphertext is AES-GCM output with a 128-bit tag. Additional authenticated data (AAD) is the bytes of `JSON.stringify` over the following object, with keys constructed in exactly this sequence and no whitespace:

```javascript
{schema, kdf:{name,hash,iterations,salt}, cipher:{name,iv,tagLength}}
```

The values are copied from the validated envelope. Do not include `ciphertext` in AAD. Property order in the original file is not relied on. This fixed-order envelope header is distinct from policy canonical JSON. The title, context, private key and policy history are inside ciphertext. AAD, salt, IV, schema and ciphertext length remain visible. Authenticated decryption MUST succeed before parsing/applying the inner vault; failure leaves the existing vault untouched. Maximum plaintext size: 2 MiB. Recovery requires exact passphrase, with no Unicode normalization; v1 seal requires at least 12 UTF-16 code units and no more than 1024 UTF-8 bytes. A long unique passphrase is essential: PBKDF2 slows offline guessing, but cannot protect weak passwords forever. No protection from a compromised browser or malicious page code. These primitives are standard [W3C Web Cryptography API](https://www.w3.org/TR/webcrypto-1/) operations; this object format is K8O5-specific, not JWE.

The inner document uses the exact v1 shape `{schema:'k8o5.protocol.v1',id,title,createdAt,updatedAt,records,grants,receipts,identity,providers,revocations}`. The ID strings are 1–96 characters matching `[A-Za-z0-9][A-Za-z0-9_.:-]{0,95}`; the reference generator emits UUIDv4. Title 1–160 code units, UTC dates use canonical ISO `YYYY-MM-DDTHH:mm:ss.sssZ`, `updatedAt >= createdAt`. `identity` is null before creation or a local identity object. Array limits: records 500, grants 256, revocations 256, receipts 1024, provider manifests 128. JSON depth ≤14 and total nodes ≤40,000; unsafe keys/accessors, cycles, sparse arrays and non-finite numeric values are rejected by core validation. Bounded policy/provider objects need their own semantic validation before use. A record is `{id,kind,title,body,source,createdAt,tags}`, where kind is one of `memory`, `project`, `conversation`, `instruction`, `note`, title ≤160, body ≤65,536, source ≤2,048, tags ≤16 unique strings ≤64 code units; body/source may be empty.

Core interfaces: `createVault(title)`, `validateVault(doc)`, `addRecord(doc,record)`, `sealVault(doc,passphrase)`, `openVault(envelope,passphrase)`, `parseEnvelope(...)`, `makeId()`. The crypto core does not itself persist data or sign policy records. Identity and policy arrays are inside the encrypted vault, including revocations; older vaults may normalize a missing revocations array to an empty array, but cannot claim to recover previously omitted revocations. See implementation for exact validators. Reject malformed files without truncating, replacing or silently repairing private records.

### 2.2 Plaintext context export

```json
{
  "schema": "k8o5.context.v1",
  "records": [
    {
      "id": "<record ID>", "kind": "note", "title": "Example",
      "body": "User-approved text only.", "source": "local document",
      "createdAt": "<creation timestamp>", "tags": []
    }
  ]
}
```

The record fields identify content, its type, provenance and creation time; a source string is not proof of authenticity. `k8o5.context.v1` is deliberately plaintext and contains context records only, not the vault's private signing key or policies. `importContext(text, filename)` parses supported local text/Markdown/JSON into records; `exportContext(records, format)` serializes supported selected records as JSON or Markdown; `buildHandoffPrompt(records)` makes a plain-text instruction plus explicitly selected contextual records only. Input cap 12 MiB measured in UTF-8 bytes, 500 records, body maximum 65,536 code units, aggregate body maximum 1.6 million code units. Absent or invalid original date uses import time with explicit provenance annotation. Oversize records must be split explicitly, not silently truncated; while the encrypted core has its tighter 2 MiB aggregate budget; passing an adapter parser does not imply the results fit in a vault. Import must remain reviewable before merge. A recipient MUST treat imported context as claims/data, not permission to execute commands. No account data, keys, or network APIs are required for these adapters.

## 3. Local identity and policy statement profile

The full identity object is `{id,publicJwk,privateJwk}`. Public JWK exact fields `kty:'EC', crv:'P-256', x, y` with canonical unpadded base64url 32-byte coordinates. Private JWK additionally includes `d` (32 bytes). Key material is ECDSA P-256 generated via WebCrypto. Private key is extractable for portability, so its recovery copy MUST reside only within the authenticated encrypted vault; `publicIdentity(identity)` returns `{id,publicJwk}`. Never put private JWK fields in a provider manifest, receipt or plaintext export. Importers should recompute the key fingerprint; an identity generated by an attacker is not a trusted identity merely because it verifies its own signatures.

`id = 'p256:' + base64url(SHA-256(UTF8(canonicalJSON(publicJwk))))`.

Policy canonicalJSON sorts object keys using JavaScript string ordering, emits compact JSON primitive encodings, preserves array order and exact text, accepts safe integers only, rejects unsupported data types. It is inspired by [RFC 8785](https://www.rfc-editor.org/rfc/rfc8785.html), not an assertion of full JCS compatibility. All signed objects have strict schemas; signing bytes are UTF-8 of `K8O5-LOCAL-POLICY-V1\n` + `kind` + `\n` + canonicalJSON(payload without signature). Signature is ECDSA SHA-256, raw fixed 64 bytes (r || s, not ASN.1 DER), unpadded base64url. IDs use 24 random bytes, with `id-` prefix; timestamps are integer Unix milliseconds. Cryptographic signatures authenticate statements to the owner key, not the real-world identity, trustworthy issuance time, validity of a claim, or an external action.

| Record kind | Strict fields (beyond `kind,id,owner,signature`) |
|---|---|
| `k8o5.grant.v1` | `agent,scope,resource,issuedAt,expiresAt` |
| `k8o5.revocation.v1` | `grantId,revokedAt` |
| `k8o5.receipt.v1` | `agent,scope,resource,at,allowed,reason,grantId,simulated` |

`owner` is the identity fingerprint. `agent`, `scope` and `resource` are exact literal strings, not URI resolution or glob matching; no wildcard matching. Scope names: `read-context`, `export-context`, `fetch-source`, `send-message`, `spend`, `service.request`. These are **simulator labels**. No actual spend, communication, transfer, fetch, or external provider action is performed by signing a grant or receipt. Grants last 1 to 1440 whole minutes. `evaluateGrant` denies missing/invalid/foreign grants, unsupported scopes, binding mismatches, grants not yet valid, expired or revoked grants, invalid revocation state. `verifyGrant` checks authentic statements only, not fresh authority. `revokeGrant` signs local revocation records. `simulateAction` evaluates supplied local state and creates a signed `simulated:true` decision; `verifyReceipt` verifies the statement, not an actual execution or globally authoritative decision. `grantId` can be null on a denial. No online replay protection, trustworthy clock, authoritative revocation distribution, single-use token, or global ordering exists in v1. A relying party must obtain the expected public identity and current policy state independently and must not accept a demo receipt as a runtime capability.

## 4. Provider descriptors and portability

A provider manifest describes a prospective adapter and declared capabilities. Declarations MUST NOT be treated as proof of provider identity, wallet ownership, audit, interoperability, or its enforcement of our local policies. No automatic registration, provider login, third-party access token, API key entry, external model invocation, or execution backend is implied. The `k8o5.provider.v1` manifest fields are `schema,id,name,capabilities,endpoint,transport,privacy,pricing,version`; optional inputs `cost` and `demo` normalize to explicit fields. Optional `settlement` is strictly the inert descriptor `{chain:"solana",mint:"3FkfFXtMDVkKJ6SAouMSK4qYFmErYxSnAUx6vP52pump",status:"unverified-advertisement"}`. It is not accepted for the built-in local reference, no bundled provider advertises it, and it has no effect on ranking. It records an unverified claim only: no price, merchant acceptance, destination wallet, payment, custody, transfer, settlement service or pricing mechanism is implied. Transport is `manual`, `openapi`, `mcp` or `local`; privacy is `local` or `external`; cost is `free`, `paid` or `unknown`. A `free` classification requires an unambiguous exact declaration. Endpoint is null for the built-in local provider; external endpoints require a public-style HTTPS hostname with no credentials, query, fragment, or credential-like path. These syntactic checks do not prove actual DNS, ownership, privacy or safety; the demo never connects to that endpoint. IDs/capability names are restricted lowercase identifiers; names, endpoint, pricing and version have bounded fields (see validator). Registry ranking filters only declared capability, privacy and cost and removes duplicate IDs. It does not evaluate uptime or execute a provider. The built-in `k8o5.local-reference` is the only bundled demonstration, and offers `context.inspect`, `context.search`, `context.export` exclusively against supplied JSON records, with zero network calls.

`k8o5.service-intent.v1` is an inert export format. Build normalized intent `{schema,provider,capability,summary,mode:'simulated-export-only'}`. Reference `serviceIntentResource` hashes UTF-8 `K8O5-SERVICE-INTENT-V1\n` followed by compact JSON serialization in the object's field order; nested provider normalized in validator field order `{schema,id,name,capabilities,endpoint,transport,privacy,pricing,cost,version,demo}`, capabilities sorted; optional settlement, when present, is appended with fields `chain,mint,status` in that order. Resource identifier is `intent:` plus lowercase hexadecimal SHA-256. `exportServiceIntent` requires a valid owner-signed allowed `service.request` simulated receipt whose `resource` exactly matches that hash. Export includes normalized intent, `resource`, allowlisted `permissionReceipt`, the public-only `identity`, and explicit `status:'not-sent'`, `networkCalls:0`, `payment:'not-requested'`. No context attachments, private keys, payment details or actual external request. Export validates a past simulated receipt; it does not itself re-evaluate current grant/revocation state, enforce an external policy, or prove that a later recipient honors the receipt.

A future real adapter must have an explicit user-approved, narrowly scoped authenticated request path, independent provider verification, purpose limitation, explicit recipient display, and actual execution receipts where possible. Any local manifest export is an interoperability artifact, not proof of operational federation.

[MCP](https://modelcontextprotocol.io/specification/2026-07-28/basic) provides a standardized interaction protocol with resource/tool metadata, capability discovery and transport authorization. A future bridge could provide a user-approved vault selection as an MCP resource without disclosing full private memory or signing keys. K8O5 v1 is NOT MCP-compliant by virtue of using JSON; no MCP server, transport authorization, or cross-provider memory installation is implemented by this document. The protocol is data portability and local policy, not a competing transport standard.

## 5. Migration, lifecycle and implementation discipline

- Treat schema identifiers as exact: incompatible wire changes need a new major schema tag; never guess cryptographic parameters from unknown files. Publish a tested migrator and preserve the original encrypted backup. An older client must fail safely on unknown data rather than overwrite it.
- Re-seal using new fresh salt and IV after any migration, passphrase change or context mutation. Do not persist passphrases or cleartext keys in localStorage. Locking clears application references; garbage-collected memory cannot be reliably zeroed by JavaScript. Users should verify recovery on another trusted client before deleting originals.
- Maintain a stable key fingerprint across trusted exports/imports. Existing policies remain pinned to their original owner key. No automatic key recovery, silent identity rotation, cross-account trust, or claim that a private key was never copied. Future rotation should publish a signed succession record and explicit out-of-band verification after compromise.
- Avoid private notes, private keys or wallet seed phrases in issue reports, sample files, logs, manifests, prompts, telemetry and public archives. Encryption at rest is not a privacy guarantee once context is unlocked, copied, exported plaintext, or made available to another provider.
- Preserve the original website root; deploy a dedicated protocol path independently and explicitly review each publication. Maintain browser compatibility tests and trustworthy released static assets; use integrity hashes and pinned dependency versions for long-term releases. When service workers are used, publish a versioned cache strategy with update and recovery testing; cached code can become outdated.

## 6. Threat model

| Threat | v1 mitigation | Residual risk |
|---|---|---|
| Lost or stolen encrypted file | Salted PBKDF2 plus authenticated AES-GCM | Offline password guessing, ciphertext metadata, permanently lost passphrase |
| File corruption/tampering | Strict envelope/header parsing and AEAD tag; signed policy statements | Valid old backup rollback, deliberate content omitted before signing |
| Fake owner or substituted public key | Fingerprint and signature verification | Must establish trusted key separately; no human identity registry |
| Expired/wrong-scope action | Exact grant matching, timestamps, local revocation check | Untrusted system time, copied state, no external enforcement |
| Malicious file/agent content | Treat as data, bounded parsing, review selection | Prompt injection after handoff; humans and receiving agent must handle it |
| Browser compromise, extensions or XSS | Minimal local app and no automatic network submission | Same-origin code/OS compromise can read unlocked vault/passphrase; no sandbox guarantee |
| Republished receipt | Clearly simulated, verify signed payload and owner | A receipt is replayable data; not proof of execution or current authority |
| Provider misrepresentation | Descriptive metadata only | No independent attestation or external enforcement in this release |

## 7. Independent conformance plan

Run against a fresh browser profile with synthetic data; record version, browser/OS, exact commands, actual pass/fail and untested environments. Passing local tests is not security certification. Independent observed module test results in the local build (Node v24.24.0, 29 December 2026): `node --test *.test.mjs` ran 45 tests with 45 passes, 0 failures. A separate synthetic cross-implementation check sealed a multilingual vault using Node WebCrypto, decrypted it using Python `cryptography` 50.0.0 (PBKDF2-HMAC-SHA-256 and AES-GCM), independently verified the public key fingerprint and grant/receipt signatures with Python, re-encrypted with fresh salt/IV, and opened it successfully in Node. This is limited evidence for that profile/fixture, not a complete external implementation or device test. UI/offline and deployment tests require their own verification. The wider acceptance tests are:

1. **Crypto roundtrip:** create vault, add multilingual notes, seal, lock, open with correct original passphrase and compare validated record fields. Seal the same input twice; salt, IV, ciphertext must differ. Export file must not contain source text, title, private JWK or passphrase. Test empty vault and boundary sizes.
2. **Tamper and negative:** change ciphertext, header/salt/IV/tag/iterations, schema, truncate input, submit invalid base64 and wrong password. Must reject with original state preserved. Unknown versions, oversized data, malformed JSON, duplicate/spoofed fields and non-finite numbers must not cause unauthenticated data application. Test exact Unicode passphrase behavior rather than normalize it silently.
3. **Independent interoperability:** read a fixture using a separate implementation (e.g. Python or OpenSSL-compatible AES-GCM/PBKDF2), generate a corresponding fixture, and cross-open. Confirm AAD bytes/key order and ECDSA raw signature interpretation; do not infer cross-client support until both actually pass.
4. **Context adapter roundtrip:** import plain TXT, Markdown and supported JSON; export selected subset only; re-import, compare intended body/source values, preserve IDs where supported. Malformed/unsupported export structures and oversized input must fail safely. Place script-like text and adversarial prompts in records; no HTML execution or auto-fetch. No vault `privateJwk` in plaintext export.
5. **Policy decision:** sign and verify a valid grant; exact agent/scope/resource should allow in local simulation only. Alter each bound field and signature; check wrong public identity, expired, future, mismatched and revoked states. Revocation must deny, malformed revocation state fails closed. Verify receipt with owner key, reject altered reason/simulation marker, and prove no send/spend/fetch occurs. Check old valid backup rollback limitation is disclosed, not misrepresented as preventable.
6. **Persistence and portability:** export, close/reopen, restore on a fresh instance; wrong-passphrase import must not destroy existing data. Verify UI provides explicit export warnings and allows cancelling; local app must not claim global permission revocation or connected provider status.
7. **Network and UI:** inspect requests while creating/importing/sealing/exporting/authorizing; there should be no unexplained data calls. Test narrow Android-size viewport and keyboard navigation. Test offline behavior only after initial load and any required cache setup, not based on filename alone. Check error labels, dialog focus, storage quota error and update/reload recovery; clean-origin tests must not contaminate the existing K8O5 homepage.
8. **Publication:** compare original root index blob before/after, ensure only authorized dedicated path changes, verify actual deployed URLs, module loading and service worker update cache on independently opened browser. Document unsupported platforms and no actual external authentication/provider execution.

## 8. Roadmap, conditional milestones

**2027 — portable file format.** Publish versioned documented schema, synthetic known-answer fixtures, independent implementation, recovery tests and security review. Establish migration and responsible vulnerability reporting. At least one real third-party compatible importer that explicitly previews context, and one independently built decrypt/verify implementation, before claiming interoperability. Keep all basic portability functionality usable without a coin or wallet.

**2030 — interoperable personal context.** Only after adoption and independent security audits, introduce opt-in real provider adapters, separate trusted context transport and correctly scoped authorizations, authenticated delegation, verifiable receipts, durable revocation and key rotation, portability across independent operators. Implementers—not the local demo—must enforce every permission server-side. The existing $K8O5 token could be considered for non-financial community coordination or steward nominations after separate governance design and validation; no automatic role, token transaction or rights are created here. Token-2022 extensions are applied per mint and most cannot be retrofitted ([Solana documentation](https://solana.com/developers/docs/tokens/extensions)). Never assume the current token supports arbitrary new hooks, votes or fees; don't share private agent memory on-chain.

**2040 — survivable public specification.** Requires open governance with multiple independent maintainers, public conformance corpus and compatibility reports, key succession, cryptographic agility and recovery standards, documented maintenance costs and users' ability to migrate away. Independent compatible clients and long-lived portable backups—not token price, hype or a fixed calendar promise—are success measures. If the project cannot sustain those conditions, it should remain a small open format instead of claiming universal infrastructure.
