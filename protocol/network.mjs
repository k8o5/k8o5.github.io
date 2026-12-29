/** K8O5 offline provider directory. Manifests describe claims, not verified uptime.
 * Import, rank and export are pure local operations. No discovery pings, remote
 * code, execution, credentials, wallet access, or payments are implemented. */
export const PROVIDER_SCHEMA = "k8o5.provider.v1";
export const INTENT_SCHEMA = "k8o5.service-intent.v1";
export const K8O5_SOLANA_MINT = "3FkfFXtMDVkKJ6SAouMSK4qYFmErYxSnAUx6vP52pump";
const transports = new Set(["manual", "openapi", "mcp", "local"]);
const privateModes = new Set(["local", "external"]);
const costs = new Set(["free", "paid", "unknown"]);
const validKey = /^[a-z0-9][a-z0-9._-]{0,95}$/;
const versionKey = /^[a-zA-Z0-9][a-zA-Z0-9._+-]{0,47}$/;
const keys = new Set(["schema","id","name","capabilities","endpoint","transport","privacy","pricing","cost","version","demo","settlement"]);
const own = (o,k) => Object.prototype.hasOwnProperty.call(o,k);
const plain = o => !!o && typeof o === "object" && (Object.getPrototypeOf(o) === Object.prototype || Object.getPrototypeOf(o) === null);
const cleanText = (t,n) => typeof t === "string" && t.trim().length > 0 && t.length <= n && !/[\x00-\x1f\x7f]/.test(t);
const compareText = (a,b) => a < b ? -1 : a > b ? 1 : 0;
const inferredCost = pricing => /^free(?:$| \(local demo, no billing\)$)/i.test(pricing.trim()) ? "free" : "unknown";
const validCap = cap => typeof cap === "string" && validKey.test(cap);
const frozen = o => Object.freeze({...o,capabilities:Object.freeze([...o.capabilities]),...(o.settlement ? {settlement:Object.freeze({...o.settlement})} : {})});
/** Syntactic endpoint checks only: no DNS lookup or connection takes place.
 * External hostnames can resolve to private hosts later; this registry NEVER
 * connects to them. Credentials, query strings, fragments and IP literal
 * endpoints other than exact localhost/loopback are deliberately rejected. */
function endpointError(endpoint, transport, privacy) {
  if (endpoint === null) return ["manual","local"].includes(transport) ? null : "A network transport needs an endpoint.";
  if (!cleanText(endpoint, 512) || endpoint !== endpoint.trim() || !/^https?:\/\//i.test(endpoint) || /[\s\\]/.test(endpoint)) return "Endpoint must be a plain absolute URL without whitespace.";
  if (transport === "local") return "The built-in local transport must have a null endpoint.";
  let url;
  try { url = new URL(endpoint); } catch { return "Endpoint is not a valid URL."; }
  if (url.username || url.password || url.search || url.hash || /[?#]/.test(endpoint)) return "Credentials, query strings and fragments are not allowed in endpoints.";
  if (!/^\/[A-Za-z0-9_./~-]*$/.test(url.pathname)) return "Use a public endpoint path without encoded data or parameters.";
  if (/(?:^|\/)(?:token|secret|api[-_]?key|password|credential|bearer)(?:\/|$)/i.test(url.pathname)) return "Credential-like endpoint paths are forbidden.";
  const host = url.hostname.toLowerCase();
  const loopback = ["localhost","127.0.0.1","[::1]"].includes(host);
  if (loopback) {
    if (privacy !== "local") return "Loopback endpoints must be explicitly labelled local.";
    if (!["http:","https:"].includes(url.protocol)) return "Local loopback endpoints require HTTP or HTTPS.";
    return null;
  }
  if (privacy !== "external") return "A non-loopback endpoint must declare external data handling.";
  if (url.protocol !== "https:") return "External endpoints require HTTPS.";
  if (host.length > 253 || !/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z][a-z0-9-]*$/.test(host)
      || host.split(".").some(label => !label || label.length > 63 || label.startsWith("-") || label.endsWith("-"))
      || /(?:^|\.)(?:localhost|local|lan|internal|home|invalid|test|example|onion)$/.test(host)) return "External endpoints need a public-style DNS name; IP literals and private/reserved suffixes are disallowed.";
  return null;
}
export function validateManifest(value) {
  const errors = [];
  if (!plain(value)) return {valid:false, errors:["Manifest must be an object."], manifest:null};
  for (const key of Object.keys(value)) if (!keys.has(key)) errors.push("Unknown or unsafe manifest field: "+key);
  for (const key of ["schema","id","name","capabilities","endpoint","transport","privacy","pricing","version"]) if (!own(value,key)) errors.push("Missing required field: "+key);
  if (value.schema !== PROVIDER_SCHEMA) errors.push("Unsupported manifest schema.");
  if (!validCap(value.id)) errors.push("Invalid provider ID.");
  if (!cleanText(value.name, 120)) errors.push("Invalid provider name.");
  if (!Array.isArray(value.capabilities) || value.capabilities.length === 0 || value.capabilities.length > 64 || !Array.from(value.capabilities).every(validCap) || new Set(value.capabilities).size !== value.capabilities.length) errors.push("Capabilities must be nonempty unique lowercase identifiers.");
  if (!transports.has(value.transport)) errors.push("Invalid transport.");
  if (!privateModes.has(value.privacy)) errors.push("Privacy must be local or external.");
  if (value.transport === "local" && value.privacy !== "local") errors.push("Local transport requires local privacy.");
  if (!cleanText(value.pricing, 300)) errors.push("Pricing must be explicit user-readable text, including Unknown if needed.");
  if (own(value,"cost") && !costs.has(value.cost)) errors.push("Invalid cost class.");
  // 'free' is accepted only with an unambiguous exact declaration. "Free trial",
  // unknown later billing, etc. must not pass a strict free-only filter.
  if (value.cost === "free" && cleanText(value.pricing, 300) && inferredCost(value.pricing) !== "free") errors.push("Free cost class requires an unambiguous Free declaration.");
  if (typeof value.version !== "string" || !versionKey.test(value.version)) errors.push("Invalid version.");
  if (own(value,"demo") && typeof value.demo !== "boolean") errors.push("Demo flag must be boolean.");
  if (transports.has(value.transport) && privateModes.has(value.privacy)) {
    const err = endpointError(value.endpoint, value.transport, value.privacy);
    if (err) errors.push(err);
  }
  if (value.id === "k8o5.local-reference" && (value.name !== "K8O5 Local Reference (DEMO)" || value.endpoint !== null || value.transport !== "local" || value.privacy !== "local" || value.version !== "1.0.0" || value.pricing !== "Free (local demo, no billing)" || value.demo !== true || (value.cost ?? "free") !== "free" || !Array.isArray(value.capabilities) || value.capabilities.length !== 3 || !["context.inspect","context.search","context.export"].every(cap=>value.capabilities.includes(cap)))) errors.push("The reserved local-reference ID cannot be replaced.");
  // An optional *unverified advertisement*, never an invoice, exchange rate,
  // transaction destination or payment authority. No provider is registered by
  // default as accepting the token. This metadata never affects execution/rank.
  if (own(value,"settlement")) {
    const s=value.settlement;
    if (!plain(s) || Object.keys(s).length!==3 || !own(s,"chain") || !own(s,"mint") || !own(s,"status") ||
        s.chain!=="solana" || s.mint!==K8O5_SOLANA_MINT || s.status!=="unverified-advertisement")
      errors.push("Invalid settlement advertisement. No price, destination, credentials or other settlement fields are accepted.");
    if (value.id==="k8o5.local-reference") errors.push("The local demo does not advertise any settlement.");
  }
  if (errors.length) return {valid:false,errors,manifest:null};
  return {valid:true,errors:[],manifest:frozen({
    schema:PROVIDER_SCHEMA, id:value.id, name:value.name.trim(),
    capabilities:[...value.capabilities].sort(compareText),
    endpoint:value.endpoint === null ? null : new URL(value.endpoint).href,
    transport:value.transport,privacy:value.privacy,pricing:value.pricing.trim(),
    cost:value.cost ?? inferredCost(value.pricing), version:value.version,demo:value.demo ?? false,
    ...(own(value,"settlement") ? {settlement:{chain:"solana",mint:K8O5_SOLANA_MINT,status:"unverified-advertisement"}} : {})
  })};
}
export function importManifest(input) {
  let obj = input;
  if (typeof input === "string") {
    if (input.length > 32768) throw new Error("Manifest is too large.");
    try { obj=JSON.parse(input); } catch { throw new Error("Invalid manifest JSON."); }
  }
  const result = validateManifest(obj);
  if (!result.valid) throw new Error(result.errors.join(" "));
  return result.manifest;
}
export function exportManifest(manifest) {
  return JSON.stringify(importManifest(manifest),null,2);
}
export const localProvider = importManifest({
  schema:PROVIDER_SCHEMA,id:"k8o5.local-reference",
  name:"K8O5 Local Reference (DEMO)",capabilities:["context.inspect","context.search","context.export"],
  endpoint:null,transport:"local",privacy:"local",pricing:"Free (local demo, no billing)",cost:"free",
  version:"1.0.0",demo:true
});
export const providerRegistry = Object.freeze([localProvider]);
/** Inputs are claims from untrusted portable manifests; rejected entries and
 * duplicate IDs are not selected. No provider is contacted. */
export function rankProviders(registry, options={}) {
  if (!Array.isArray(registry) || !plain(options)) throw new TypeError("Expected a manifest array and filter object.");
  const {capability,privacy="any",maxCost="any"} = options;
  if (capability !== undefined && !validCap(capability)) throw new Error("Invalid capability filter.");
  if (!["local","external","any"].includes(privacy)) throw new Error("Invalid privacy filter.");
  if (!["free","any"].includes(maxCost)) throw new Error("Invalid cost filter.");
  const byId=new Map(), duplicates=new Set();
  for (const entry of registry) {
    const result=validateManifest(entry);
    if (!result.valid) continue;
    if (byId.has(result.manifest.id)) duplicates.add(result.manifest.id);
    else byId.set(result.manifest.id,result.manifest);
  }
  return [...byId.values()].filter(p=>!duplicates.has(p.id)
    && (!capability || p.capabilities.includes(capability))
    && (privacy==="any" || p.privacy===privacy)
    && (maxCost==="any" || p.cost==="free"))
    .sort((a,b)=>(a.privacy==="local"?0:1)-(b.privacy==="local"?0:1)
      || ["free","paid","unknown"].indexOf(a.cost)-["free","paid","unknown"].indexOf(b.cost)
      || compareText(a.id,b.id));
}
/**
 * Built-in demonstration: deterministic local operations on caller-supplied
 * JSON records. No generated summaries or promises of search outside input.
 * No storage or network calls. Returns referenced input records only.
 */
export function runLocalReference({capability,records=[],query=""}={}) {
  if (!localProvider.capabilities.includes(capability)) throw new Error("Unsupported local reference capability.");
  if (!Array.isArray(records) || records.length > 10000 || typeof query !== "string" || query.length>1024) throw new Error("Invalid local reference input.");
  const encoded = JSON.stringify(records);
  if (typeof encoded !== "string" || encoded.length>10000000) throw new Error("Local input is too large or not JSON.");
  const copy=JSON.parse(encoded);
  const hits=capability==="context.search" ? copy.filter(r=>JSON.stringify(r).toLowerCase().includes(query.toLowerCase())) : copy;
  const result=capability==="context.inspect" ? {recordCount:copy.length} : {records:hits};
  return {providerId:localProvider.id,capability,mode:"local-demo",networkCalls:0,...result};
}

/** Build and hash the intent before obtaining a local policy receipt.
 * Receipt resource binds the complete normalized manifest, capability and
 * exact user-visible summary; changing any one invalidates the receipt.
 * The intent includes no context attachment, private key or payment action.
 */
function intentBody({provider,capability,summary}={}) {
  provider=importManifest(provider);
  if (!provider.capabilities.includes(capability)) throw new Error("Provider does not claim that capability.");
  if (!cleanText(summary,2048)) throw new Error("Supply an explicit single-line service summary (max 2048 characters).");
  return {schema:INTENT_SCHEMA,provider,capability,summary,mode:"simulated-export-only"};
}
export async function serviceIntentResource(input) {
  const intent=intentBody(input);
  const bytes=new TextEncoder().encode("K8O5-SERVICE-INTENT-V1\n"+JSON.stringify(intent));
  const digest=new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256",bytes));
  return "intent:"+Array.from(digest,b=>b.toString(16).padStart(2,"0")).join("");
}
export async function exportServiceIntent({provider,capability,summary,permissionReceipt,identity}={}) {
  const intent=intentBody({provider,capability,summary});
  const resource=await serviceIntentResource({provider,capability,summary});
  if (!plain(permissionReceipt) || permissionReceipt.kind !== "k8o5.receipt.v1" ||
      permissionReceipt.scope !== "service.request" || permissionReceipt.resource !== resource || permissionReceipt.agent !== intent.provider.id ||
      permissionReceipt.allowed !== true || permissionReceipt.simulated !== true)
    throw new Error("An allowed simulated local policy receipt bound to this exact intent is required.");
  const {verifyReceipt,publicIdentity}=await import("./policy.mjs");
  if (!(await verifyReceipt(permissionReceipt,identity))) throw new Error("Policy receipt signature or identity is invalid.");
  // Explicit field allowlist rather than serializing caller objects, preventing
  // accidental export of private key or arbitrary receipt fields.
  const owner=publicIdentity(identity);
  const safeOwner={id:owner.id,publicJwk:{kty:owner.publicJwk.kty,crv:owner.publicJwk.crv,x:owner.publicJwk.x,y:owner.publicJwk.y}};
  const receipt={};
  for (const k of ["kind","id","owner","agent","scope","resource","at","allowed","reason","grantId","simulated","signature"]) receipt[k]=permissionReceipt[k];
  return JSON.stringify({...intent,resource,permissionReceipt:receipt,identity:safeOwner,status:"not-sent",networkCalls:0,payment:"not-requested"},null,2);
}
