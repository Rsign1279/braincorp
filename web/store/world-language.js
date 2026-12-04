import { getWorldLocations, getWorldProduct, normalizeWorldName, resolveWorldProduct, WORLD_PRODUCTS, WORLD_ZONES } from "./world-catalog.js";
import { resolveStoreAddress } from "./world-directory.js";

const readVerb = /^(?:can you |could you |would you |will you |i want you to |i need you to |please )*/;
const aboutAvailability = /^(?:go (?:and )?)?(?:check(?: whether| if| for| on)?|look for|i(?: am|['’]m) looking for|find(?: me)?|search for|scan for|scan(?: the shelf)?(?: for)?|count|see (?:if|whether)|tell me (?:if|whether)|do (?:we|you) have|is there|are there|how (?:many|much)|where (?:can i find|do you keep|are|is)|which aisle (?:has|carries)|locate|try(?: looking for| checking(?: for)?)?)\s+(.+)$/;
const lookingUp = /^(?:where\b|which aisle\b|locate\b)/;
const followUp = /^(?:(?:it|they|that (?:same )?(?:one|item|product)|the same (?:one|item|product)))(?:\b|$)/;
const reserve = /\b(?:back\s*room|stock\s*room|reserve(?: bins?| stock)?)\b/;
const sales = /\b(?:sales floor|shel(?:f|ves)|displays?|aisle(?: [1-9]\d?)?)\b/;
const branch = /\b(?:if (?:it|they|(?:the|that) (?:shelf|shelves|display|freezer|cooler)) (?:isn'?t|aren'?t|is not|are not|is out|are out|is empty|are empty|is gone|are gone)|if (?:it['’]s|they['’]re) (?:gone|absent|not there|out|missing|empty)|if (?:there (?:isn'?t|aren'?t|is no|are no)|(?:we |you )?(?:can'?t|don'?t) find|none|absent|not there|empty|out of stock))\b/;
const aisleNumbers = "one two three four five six seven eight nine ten eleven twelve thirteen fourteen".split(" ");
const zonesByName = new Map(WORLD_ZONES.flatMap(zone => [zone.id, zone.label, zone.name]
  .filter(Boolean).map(name => [normalizeWorldName(name), zone.id])));

function namedDestination(request) {
  const aisle = /\baisle (?:number )?(\d{1,2}|[a-z]+)\b/.exec(request)?.[1];
  const number = /^\d+$/.test(aisle ?? "") ? Number(aisle) : aisleNumbers.indexOf(aisle) + 1;
  if (number > 0) return `aisle-${String(number).padStart(2, "0")}`;
  const segments = [...request.matchAll(/\b(?:in|at|near|from) (?:the )?(.+?)(?=\s+(?:on|in|at|or|and|if|only|then|for)\b|[.!?,]|$)/g)];
  return segments.map(([, name]) => zonesByName.get(normalizeWorldName(name).replace(/ (?:section|department)$/, "")))
    .find(zoneId => zoneId && zoneId !== "stockroom");
}

function cleanRequest(input) {
  return String(input ?? "").normalize("NFKC").toLowerCase().trim()
    .replace(/^(?:(?:hey|ok|okay)[ ,]+)?stock\s?trace[ ,]+/, "")
    .replace(readVerb, "").replace(/[.!?\\]+$/, "").trim();
}

export function isWorldSequence(input) {
  const text = cleanRequest(input);
  const steps = text.matchAll(/(?:[.!?;]\s+|\b(?:then|after that|before you|after you|and)\s+)(?:please\s+)?(check|scan|inspect|count|visit|go|head|drive|navigate|take|move|return|send|notify|tell|ask|find|look|restock|replenish)\b/g);
  for (const step of steps) {
    const remainder = text.slice(step.index + step[0].length);
    const prior = text.slice(0, step.index);
    if (/^(?:go|come)\s+$/.test(prior) && /^and\s/.test(step[0])) continue;
    if (step[1] === "return" && /\b(?:floor|ground)\b/.test(prior) &&
        /^\s+(?:them|each(?: item)?|what you find)\b/.test(remainder)) continue;
    if (["check", "scan", "look"].includes(step[1]) && branch.test(prior.split(/[.!?;]/).at(-1)) &&
        /^\s+(?:(?:in|inside) )?(?:the )?(?:back\s*room|stock\s*room|reserve)\b/.test(remainder)) continue;
    return true;
  }
  return false;
}

export function isWorldLocationQuestion(input) {
  const request = cleanRequest(input);
  return /^(?:where (?:can i find|is|are|do you keep)|which aisle (?:has|is|carries)|tell me where|look up)\b/.test(request)
    && !/\b(?:and|then) (?:check|scan|count|go|navigate|take|return|ask|tell)\b/.test(request);
}

function productWords(subject) {
  return subject.trim()
    .replace(/^(?:(?:we|you|the store) (?:actually |still )?have |there (?:are|is) |there['’]?s |(?:the )?(?:inventory|stock)(?: (?:of|for))? |(?:extra|any|some|the|a|an) )+/, "")
    .replace(/^(?:tubs?|pints?|cartons?|units?|boxes?|bags?) of /, "")
    .replace(/^(?:exact|specific) /, "")
    .replace(/ (?:do we have|do you have|(?:is |are )?(?:still )?(?:there|available|in stock|left))(?: |$).*$/, "")
    .replace(/ (?:from|on|in|at|across|anywhere in) (?:the |all |any )?(?:shelf|shelves|aisles?|freezer(?: section| aisle)?|cooler(?: aisle)?|stock\s*room|back\s*room|reserve(?: bins?)?|store|displays?)(?:\b|$).*$/, "")
    .replace(/\s*,\s*$/, "").replace(/\s+(?:is|are)$/, "").trim();
}

function compiled(step, label, strict = true) {
  return { outcome: "plan", plan: { steps: step }, label, strict };
}

function inspectAddress(text) {
  const request = /^(where (?:is|are|can i find)|look up|locate|go to|drive to|navigate to|visit|inspect|check) (?:the )?(.+)$/.exec(text);
  if (!request) return null;
  const [, verb, subject] = request;
  const address = resolveStoreAddress(subject);
  if (!address) return null;
  const action = /^(?:where|look up|locate)/.test(verb) ? "lookup" :
    /^(?:inspect|check)$/.test(verb) ? "inspect" : "navigate";
  if (action !== "lookup" && !address.approach) return null;
  const message = action === "lookup" ? `I’ll find ${address.label} on the map.` :
    action === "inspect" ? `I’ll inspect the location marker at ${address.label}.` : `I’ll drive to ${address.label}.`;
  return compiled([{ action, locationId: address.id, ...(action === "lookup" && { scope: "all" }) }], message);
}

function resolveProductRequest(resolved, request) {
  if (resolved.status === "ambiguous") {
    const choices = resolved.products;
    return {
      outcome: "clarify",
      productRequest: { ...request, candidateIds: choices.map(row => row.id) },
      message: `Which product should I check? ${choices.map(row => row.label).join(", ")}.`,
    };
  }
  if (resolved.status !== "found") return { outcome: "unknown", productRequest: request };
  const { action, scope, zoneId, checkReserveIfEmpty } = request;
  const { id: itemId, label } = resolved.product;
  const steps = scope === "all" && zoneId
    ? [{ action, itemId, scope: "sales", zoneId }, { action, itemId, scope: "reserve" }]
    : [{ action, itemId, scope, ...(zoneId && { zoneId }) }];
  if (checkReserveIfEmpty) steps.push({ action: "scan", itemId, scope: "reserve", when: "previous-empty" });
  return compiled(steps, action === "lookup" ? `I’ll look up ${label} on the store map.` :
    checkReserveIfEmpty ? `I’ll check for ${label} and visit reserve if the shelf is empty.` :
      scope === "reserve" ? `I’ll check the mapped reserve bins for ${label}.` :
        scope === "all" ? `I’ll check both the shelves and back room for ${label}.` :
          `I’ll check the mapped shelf stock for ${label}.`);
}

function resolveProductReply(name, pending) {
  const resolved = resolveWorldProduct(name);
  if (!pending?.candidateIds) return resolved;
  const offered = result => (result.status === "found" ? [result.product] : result.products)
    .filter(product => pending.candidateIds.includes(product.id));
  let candidates = offered(resolved);
  if (!candidates.length && pending.subject) {
    candidates = offered(resolveWorldProduct(`${name} ${pending.subject}`));
  }
  if (candidates.length === 1) return { status: "found", product: candidates[0] };
  if (!candidates.length && resolved.status === "unknown") return resolved;
  return { status: "ambiguous", products: candidates.length ? candidates : pending.candidateIds.map(getWorldProduct) };
}

export function interpretWorldRequest(input, { lastItemId = null, pendingProduct = null, allowBareProduct = true } = {}) {
  const text = cleanRequest(input).replace(/^(?:and then|then|now|also) (?=check|find|scan|look|count|go|see)/, "");
  if (isWorldSequence(text)) return { outcome: "complex" };
  const lastProduct = lastItemId && WORLD_PRODUCTS.find(row => row.id === lastItemId);
  const reserveFollowUp = /^(?:what about|how about|and|check) (?:in |the )?(?:the )?(?:reserve(?: stock| bins?)?|back\s*room|stock\s*room)$/.test(text) ||
    /^(?:is|are) (?:it|they|that one|the same item) (?:in|out) (?:the )?(?:back|stock\s*room|reserve)$/.test(text) ||
    /^(?:try|look in|check) (?:the )?(?:reserve(?: bins?)?|back\s*room|stock\s*room) for (?:it|that (?:same )?(?:item|one|product))$/.test(text);
  if (lastProduct && reserveFollowUp) {
    return compiled([{ action: "scan", scope: "reserve", itemId: lastItemId }], "I’ll check the reserve bins for that same product.");
  }
  if (lastProduct && /^(?:is|are) (?:it|they|that one|the same item) (?:still )?(?:there|available|in stock)(?: now)?$/.test(text)) {
    return compiled([
      { action: "scan", scope: "sales", itemId: lastItemId },
      { action: "scan", scope: "reserve", itemId: lastItemId, when: "previous-empty" },
    ], `I’ll check ${lastProduct.label} again and go to reserve if the shelf is empty.`);
  }
  if (/^(?:transfer|move|bring|take|carry)\b.*\bfrom\b.*\bto\b/.test(text) ||
      /^(?:resume|continue|finish) (?:the )?(?:stock |item )?transfer$/.test(text)) {
    return { outcome: "complex", stockTransfer: true };
  }
  if (/^(?:inspect|scan|count|check) (?:the )?(?:entire |whole )?(?:store|sandbox) (?:stock|merchandise|inventory|products)$/.test(text) ||
      /^(?:count|check|report|scan|show|how (?:much|many))\b.*\b(?:every|each|all) (?:the )?(?:sku|product|item)s?\b/.test(text) ||
      /^(?:count|check|report|scan|show)\b.*\b(?:sales floor|reserve|back\s*room|stock\s*room) (?:stock|inventory)\b/.test(text)) {
    const zoneId = namedDestination(text);
    const hasSales = sales.test(text) || Boolean(zoneId);
    const hasReserve = reserve.test(text);
    const scope = hasReserve && !hasSales ? "reserve" : hasSales && !hasReserve ? "sales" : "all";
    const steps = zoneId && hasReserve ? [{ action: "scan", scope: "sales", zoneId }, { action: "scan", scope: "reserve" }]
      : [{ action: "scan", scope, ...(zoneId && { zoneId }) }];
    const label = zoneId ? "I’ll scan the requested mapped locations." : scope === "all" ? "I’ll scan the mapped shelves and reserve bins."
      : scope === "reserve" ? "I’ll scan the mapped reserve bins." : "I’ll scan the mapped sales floor.";
    return compiled(steps, label);
  }
  const locationFirst = /^(?:go (?:and )?)?(?:check|inspect|scan|search) (?:(?:only|just) )?(?:the )?((?:shelf|shelves|aisle|stock\s*room|back\s*room|reserve)\b.*?) for (.+)$/.exec(text);
  const subjectOfRequest = locationFirst?.[2] ?? aboutAvailability.exec(text)?.[1];
  if (allowBareProduct && (!subjectOfRequest || /^try\s/.test(text))) {
    const name = text.replace(/^(?:i meant|make that|try)\s+|^actually[ ,]+|(?:,?\s+please)$/, "");
    if (/^\d{8,14}$/.test(name)) return null;
    const resolved = resolveProductReply(name, pendingProduct);
    if (resolved.status !== "unknown") {
      const tryProduct = /^try\s/.test(text);
      return resolveProductRequest(resolved, pendingProduct ?? {
        action: "scan", scope: tryProduct ? "sales" : "all", checkReserveIfEmpty: tryProduct, subject: name,
      });
    }
  }
  if (!subjectOfRequest) return inspectAddress(text);
  const lookup = lookingUp.test(text);
  const conditional = branch.test(text) || /\bif not\s*(?:[,.;]|(?:try|check|look)\b)/.test(text);
  const hasReserve = reserve.test(text);
  const hasShelf = sales.test(text);
  const [current] = subjectOfRequest.split(/(?:[?.!]\s+|,?\s+and\s+then\b|,?\s+then\b|,?\s+(?:and\s+)?if\b)/);
  const productClause = conditional && hasReserve ? current.replace(/,\s*(?:and\s+)?(?:try|check|scan|look|go to)\b.*$/, "") : current;
  const zoneId = namedDestination(text);
  const lastLocation = /\b(?:from|in|at|near) (.+)$/.exec(productClause);
  const subject = zoneId && lastLocation && namedDestination(lastLocation[0]) === zoneId
    ? productClause.slice(0, lastLocation.index).trim() : productClause;
  const rawProduct = productWords(subject);
  if (!rawProduct || /^(?:the )?(?:aisle|shelves?|floor|bay|stockroom|reserve|door|cooler|condition|store|inventory|route|order|tote|checkpoint)(?:\b|$)/.test(rawProduct)
      || /^(?:\d{8,14}|(?:barcode|sku|gtin|upc)\s+.+)$/.test(rawProduct)) return null;
  const referenced = followUp.test(rawProduct) && WORLD_PRODUCTS.find(row => row.id === lastItemId);
  const resolved = referenced ? { status: "found", product: referenced } : resolveWorldProduct(rawProduct);
  if (resolved.status === "unknown") {
    const mapped = inspectAddress(text);
    if (mapped) return mapped;
  }
  const scope = hasReserve && hasShelf && !conditional ? "all" : hasReserve && !conditional ? "reserve" : "sales";
  const action = lookup ? "lookup" : "scan";
  const onlyShelf = /\b(?:only|just)\b/.test(text) && (hasShelf || zoneId);
  return resolveProductRequest(resolved, {
    action, scope: lookup && !hasReserve ? "sales" : scope,
    ...(zoneId && scope !== "reserve" && { zoneId }),
    checkReserveIfEmpty: !lookup && scope === "sales" && (conditional || !onlyShelf),
    subject: rawProduct,
  });
}

export function respectsWorldRequest(proposed, local) {
  if (local?.outcome === "unknown" && local.productRequest) {
    return proposed.steps.every(step => step.action === "report" ||
      step.action === local.productRequest.action && Boolean(step.itemId));
  }
  if (local?.outcome !== "plan" || !local.strict) return true;
  const fields = ["action", "itemId", "scope", "when"];
  const expected = local.plan.steps;
  const actual = proposed.steps.filter(step => step.action !== "report");
  return expected.length === actual.length && expected.every((step, index) => {
    const proposed = actual[index];
    if (!fields.every(field => (step[field] ?? null) === (proposed[field] ?? null))) return false;
    if (["zoneId", "locationId"].every(field => (proposed[field] ?? null) === (step[field] ?? null))) return true;
    const relevant = getWorldLocations(step.itemId).filter(row => step.scope === "all" || row.kind === (step.scope === "sales" ? "shelf" : "reserve"));
    return ["zoneId", "locationId"].every(field => (proposed[field] ?? null) === (step[field] ?? null) ||
      !step[field] && proposed[field] && relevant.length && relevant.every(row => row[field] === proposed[field]));
  });
}
