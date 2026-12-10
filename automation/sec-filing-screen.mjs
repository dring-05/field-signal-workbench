#!/usr/bin/env node
/**
 * First-pass SEC filing lead screen. Primary sources only; every match needs
 * human review. No investment conclusion is generated.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const SEC = 'https://www.sec.gov';
const DATA = 'https://data.sec.gov';
const TICKER_EXCHANGE_URL = `${SEC}/files/company_tickers_exchange.json`;
const ELIGIBLE_FORMS = new Set(['8-K', '10-K', '10-Q', '6-K', '20-F']);
const MAX_FILINGS_TO_SCREEN_PER_SCAN = 250;
const MAX_UNMATCHED_FILERS_REPORTED = 1000;
const AI_PATTERNS = [
  /\bartificial intelligence\b/gi,
  /\bgenerative\s+AI\b/gi,
  /\bmachine learning\b/gi,
  /\bAI[- ](?:powered|enabled|driven|based|infrastructure|computing|data cent(?:er|re)s?)\b/gi,
  /\bAI[- ](?:focused|oriented|related|adjacent|native|first)\b/gi,
  /\bAI\s+(?:platform|business|products?|services?|strategy|operations?|segment|solutions?|systems?|models?|technology|investment|opportunity|initiative|division|focus|roadmap|contract|revenue|customers?)\b/gi,
  /\blarge language models?\b/gi,
];
const NAME_CHANGE = /\b(?:changed|change|changing|changes)\s+(?:(?:its|the company's|the issuer's)\s+)?(?:corporate\s+)?name\s+(?:from\s+.{1,140}?\s+)?to\s+.{1,140}|\bname change\b|\bchange of name\b|\b(?:renamed|re-named)\s+(?:itself\s+)?(?:as|to)\b/gi;
const NAME_CHANGE_EXPLICIT = /\b(?:name change|change of name|changed\s+(?:(?:its|the company's|the issuer's)\s+)?(?:corporate\s+)?name|renamed\s+(?:itself\s+)?(?:as|to))\b/i;
const OPERATIONAL_CONTEXT = /\b(?:customer|commercial|revenue|product|service|business|segment|launch|contract|facility|data cent(?:er|re)|compute|GPU|operations?|strategy|plan|license|licen[cs]e|acquisition|manufactur|deploy|capital|financ)\w*\b/i;
const RISK_HEADING = /\b(?:risk factors|risks related to|forward-looking statements|cautionary statement)\b/i;
const RISK_LIST_HEADING = /\b(?:business and operational risks|operational risks|cybersecurity risks|technology risks|risk factors)\b/i;
const EXPLICIT_RISK_LIST = /\b(?:risks?\s+and\s+uncertainties|uncertainties\s+and\s+risks?)\b/i;
const RISK_SECTION_START = /\b(?:item\s+1a\s*[.:]?\s*)?(?:risk factors|risks related to)\b/gi;
const ITEM_SECTION_HEADING = /\bitem\s+(?:\d{1,2}[a-z]?|[ivx]{1,4})\s*[.:]/gi;
const BIOGRAPHY_CONTEXT = /\b(?:biograph(?:y|ical)|professional background|career history|previously served|formerly served|prior to joining|before joining|appointed to the board|director nominee|board nominee|served as.{0,100}\b(?:at|for)\b|experience\s+(?:with|at)\s+.{1,100}\bspans?\s+over\s+.{1,30}\b(?:years?|decades?)|held\s+(?:a number of\s+)?leadership positions|career\s+(?:at|with)\s+.{1,100}\bover\s+.{1,30}\b(?:years?|decades?))\b/i;
const BIOGRAPHY_ROLE_CONTEXT = /\b(?:serves?|served|appointed)\s+as\b.{0,100}\b(?:chief|president|director|officer|executive|CEO|CFO|CTO|COO)\b/i;
const COMMODITY_AI_DEMAND = /\b(?:critical minerals?|silver|antimony|copper|lithium|nickel|cobalt|rare earths?|semiconductors?|chips?)\b[\s\S]{0,160}\b(?:support(?:s|ing)?|needed to|supply(?:ing|ies)?|meet(?:ing)?|benefit(?:s|ing)? from|driven by|fuel(?:ing|s)?)\b[\s\S]{0,120}\b(?:artificial intelligence|AI)\b/i;
const AI_GLOSSARY = /\b(?:artificial intelligence|generative AI|machine learning|AI)\s+(?:is|means|refers to|describes|includes)\b|\b(?:defined|used)\s+(?:herein\s+)?to\s+mean\b/i;
const GLOSSARY_CONTEXT = /\bglossary of (?:defined )?terms\b|\bterm\s+definition\b|\bAI\s+artificial intelligence\b/i;
const AI_CYBER_RISK = /\bAI[- ](?:driven|powered|enabled|based)\s+(?:cyber)?(?:attacks?|threats?|phishing|malware|ransomware)\b|\b(?:cyberattacks?|threat actors|malware|ransomware|phishing|hacking)\b.{0,100}\b(?:AI[- ](?:driven|powered|enabled|based)|artificial intelligence)\b/i;
const AI_LEGAL_RISK = /\b(?:artificial intelligence|generative AI|machine learning|AI)\b.{0,120}\b(?:laws?|regulations?|regulatory requirements?|privacy rules?)\b/i;
const AI_GOVERNANCE = /\b(?:AI|artificial intelligence|machine learning)\b.{0,180}\b(?:board oversight|board committee|committee oversight|governance|framework|policy|policies|oversight|risk committee|technology committee)\b|\b(?:board oversight|board committee|committee oversight|governance|framework|policy|policies|oversight|risk committee|technology committee)\b.{0,180}\b(?:AI|artificial intelligence|machine learning)\b/i;
const AI_VENDOR_TOOL = /\b(?:third[- ]party|vendor|supplier|enterprise[- ]level license|licensed tool|external provider)\b.{0,180}\b(?:AI|artificial intelligence|machine learning|algorithmic)\s+(?:technology|tool|service|platform|model)s?\b|\b(?:AI|artificial intelligence|machine learning)\s+(?:technology|tool|service|platform|model)s?\b.{0,180}\b(?:third[- ]party|vendor|supplier|enterprise[- ]level license|licensed tool|external provider)\b/i;
const DISPOSED_AI_ASSET = /\b(?:disposal of|disposed of|sale of|wound\s+down|ceased operations? in)\b.{0,220}\b(?:AI|artificial intelligence|machine learning)\b|\b(?:AI|artificial intelligence|machine learning|platform software|data cent(?:er|re))\b.{0,220}\b(?:asset was removed|business was sold|operations? ceased|subsidiaries? were disposed)\b/i;
const AI_ACTIVITY_NEGATION = /\b(?:not|never|no longer|has not|have not|had not|did not|does not|will not|cannot|can't|hasn't|haven't|hadn't|didn't|doesn't|won't|not yet)\b/i;
const AI_ACTIVITY_VERB = /\b(?:launch(?:ed|es|ing)?|introduc(?:ed|es|ing)|deploy(?:ed|s|ing)?|develop(?:ed|s|ing)?|built|build(?:s|ing)?|open(?:ed|s|ing)?|commission(?:ed|s|ing)?|operat(?:ed|es|ing)|provid(?:ed|es|ing)|offer(?:ed|s|ing)|sell|sells|sold|generat(?:ed|es|ing)|recogniz(?:ed|es|ing)|secur(?:ed|es|ing)|sign(?:ed|s|ing)|acquir(?:ed|es|ing)|invest(?:ed|s|ing)|licens(?:ed|es|ing)|manufactur(?:ed|es|ing)|produc(?:ed|es|ing)|integrat(?:ed|es|ing)|releas(?:ed|es|ing)|start(?:ed|s|ing)|began|commenc(?:ed|es|ing)|commercializ(?:ed|es|ing)|contract(?:ed|s|ing)|receiv(?:ed|es|ing)|install(?:ed|s|ing)|deliver(?:ed|s|ing)|us(?:e|es|ed|ing))\b/i;
const INTERNAL_AI_USE = /\b(?:internally|internal(?: use| operations?| customer support)?|back[- ]office|administrative (?:tasks?|work)|employee[- ](?:facing|productivity)|for (?:our|the company'?s) own use|in[- ]house)\b/i;
const EXTERNAL_AI_OFFERING = /\b(?:customer[- ]facing|commercially available|sold to customers|offered to customers|provided to customers|external customers?|customer revenue|third[- ]party customers?)\b/i;
const THIRD_PARTY_ATTRIBUTION = /\b(?:according to|as reported by|quoted by|citing|the report by|a report from|the article by|our (?:customer|supplier|vendor|partner|competitor)|(?:customer|supplier|vendor|partner|competitor)'s)\b/i;
const THIRD_PARTY_ACTION = /\b(?:customer|supplier|vendor|partner|competitor|analyst|consultant|industry|third[- ]party)\b.{0,100}\b(?:launched|uses?|used|provides?|offers?|developed|announced|plans?|expects?|claims?|invested|deployed)\b/i;
const COMPLETED_OPERATING_ACTION = /\b(?:launched|introduced|deployed|developed|built|opened|commissioned|operates?|provided|provides|offer(?:s|ed|ing)?|sell(?:s|ing)?|sold|generated|recognized|secured|signed|acquired|invested|licensed|manufactures?|produces?|integrated|released|began|started|commenced|commercialized|contracted|received|installed|delivered|is using|are using|uses)\b/i;
const PLANNED_OPERATING_ACTION = /\b(?:plans?\s+to|expects?\s+to|intends?\s+to|will\s+(?:launch|deploy|develop|build|open|provide|sell|produce|operate|commercialize|integrate|begin|start|commence)|is\s+(?:planned\s+to|launching|developing)|are\s+(?:planned\s+to|launching|developing)|proposed\s+to|seeks?\s+to)\b/i;
const SEC_TIME_ZONE = 'America/New_York';
const OPERATING_FACTS = {
  'us-gaap': {
    revenue: ['RevenueFromContractWithCustomerExcludingAssessedTax', 'Revenues', 'SalesRevenueNet'],
    grossProfit: ['GrossProfit'],
    operatingIncome: ['OperatingIncomeLoss', 'OperatingIncomeLossContinuingOperations'],
    netIncome: ['NetIncomeLoss'],
  },
  'ifrs-full': {
    revenue: ['Revenue'],
    grossProfit: ['GrossProfit'],
    operatingIncome: ['OperatingProfitLoss'],
    netIncome: ['ProfitLoss'],
  },
};
const INSTANT_FACTS = {
  'us-gaap': {
    cash: ['CashAndCashEquivalentsAtCarryingValue'],
    currentDebt: ['LongTermDebtCurrent', 'ShortTermBorrowings'],
    longTermDebt: ['LongTermDebtNoncurrent'],
  },
  'ifrs-full': {
    cash: ['CashAndCashEquivalents'],
    currentDebt: ['BorrowingsCurrent'],
    longTermDebt: ['BorrowingsNoncurrent'],
  },
};

function insideRiskSection(text, index) {
  const headings = [...text.matchAll(RISK_SECTION_START)];
  let current = null;
  for (const heading of headings) {
    if (heading.index > index) break;
    current = heading;
  }
  if (!current) return false;
  ITEM_SECTION_HEADING.lastIndex = current.index + current[0].length;
  const next = ITEM_SECTION_HEADING.exec(text);
  return !next || index < next.index;
}

export function plainText(html) {
  return String(html ?? '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/&quot;|&#34;/gi, '"').replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

export function analyzeText(text) {
  const normalized = String(text ?? '').replace(/\s+/g, ' ');
  const hits = [];
  for (const pattern of AI_PATTERNS) {
    pattern.lastIndex = 0;
    let match;
    while ((match = pattern.exec(normalized))) {
      const start = Math.max(0, match.index - 220);
      const end = Math.min(normalized.length, match.index + match[0].length + 220);
      const context = normalized.slice(start, end);
      const before = normalized.slice(Math.max(0, match.index - 1200), match.index);
      const sentence = sentenceAt(normalized, match.index, match[0].length);
      const evidenceClass = classifyAiEvidence(sentence, match[0], {fullText: normalized, index: match.index, priorText: before.slice(-500)});
      if (evidenceClass !== 'operating-disclosure' && evidenceClass !== 'planned-operating-disclosure') continue;
      if (!OPERATIONAL_CONTEXT.test(context)) continue;
      hits.push({ term: match[0], context: context.trim(), sentence, evidenceClass });
      if (hits.length >= 30) return hits;
    }
  }
  return hits;
}

/** Classify an AI passage before it can become a changed-disclosure lead. */
export function classifyAiEvidence(text, term = '', {fullText = text, index = null, priorText = ''} = {}) {
  const sentence = evidenceSentence(text, term);
  const source = evidenceClause(sentence, term);
  const savedContext = String(text ?? '');
  if ((Number.isInteger(index) && insideRiskSection(String(fullText ?? ''), index)) || RISK_HEADING.test(priorText) || RISK_LIST_HEADING.test(savedContext) || EXPLICIT_RISK_LIST.test(source) || EXPLICIT_RISK_LIST.test(savedContext)) return 'risk-boilerplate';
  if (isBiographySentence(source)) return 'biography';
  if (COMMODITY_AI_DEMAND.test(source)) return 'industry-demand-mention';
  if (AI_GLOSSARY.test(source) || GLOSSARY_CONTEXT.test(source)) return 'glossary-or-definition';
  if (THIRD_PARTY_ATTRIBUTION.test(source) || THIRD_PARTY_ACTION.test(source)) return 'third-party-mention';
  if (isNegatedAiActivity(source, term)) return 'negative-or-not-current';
  if (isInternalOnlyAiUse(source, term)) return 'internal-tool-use';
  const hasCommercialOutcome = /\b(?:customers?|revenue|sales|products?|services?|contracts?|purchase orders?|backlog|capacity|facilit(?:y|ies)|data cent(?:er|re)|compute|production|deliveries)\b/i.test(source);
  // The AI term, commercial outcome, and action must survive in the same
  // AI-bearing clause. This allows issuer-authored passive wording such as
  // "capacity leasing for customers will begin" while preventing an
  // unrelated acquisition in a neighboring clause from supplying the verb.
  if (hasCommercialOutcome && COMPLETED_OPERATING_ACTION.test(source)) return 'operating-disclosure';
  if (AI_CYBER_RISK.test(source) || AI_LEGAL_RISK.test(source)) return 'risk-boilerplate';
  if (AI_GOVERNANCE.test(source)) return 'governance-or-oversight';
  if (AI_VENDOR_TOOL.test(source)) return 'third-party-tool-use';
  if (DISPOSED_AI_ASSET.test(source)) return 'disposed-or-former-asset';
  if (hasCommercialOutcome && PLANNED_OPERATING_ACTION.test(source)) return 'planned-operating-disclosure';
  return 'low-confidence-mention';
}

/** Keep an explicit denial from becoming a current operating disclosure. */
function isNegatedAiActivity(sentence, term = '') {
  const source = String(sentence ?? '');
  const segments = source.split(/[,;]|\b(?:but|though|however|although|whereas|while|except|unless)\b/i);
  const aiTerm = /\b(?:AI|artificial intelligence|machine learning|large language models?)\b/i;
  return segments.some(segment => {
    const value = segment.trim();
    if (term && !value.toLowerCase().includes(String(term).toLowerCase())) return false;
    if (!value || !aiTerm.test(value) || !AI_ACTIVITY_NEGATION.test(value) || !AI_ACTIVITY_VERB.test(value)) return false;
    // The negative must be close to an AI term and an activity verb. This
    // avoids letting a separate negated clause suppress a positive disclosure.
    const termIndex = value.toLowerCase().indexOf(String(term ?? '').toLowerCase());
    const aiIndex = termIndex >= 0 ? termIndex : value.search(aiTerm);
    const negation = value.match(AI_ACTIVITY_NEGATION);
    const activity = value.match(AI_ACTIVITY_VERB);
    if (aiIndex < 0 || !negation || !activity) return false;
    const distance = Math.max(
      Math.abs(aiIndex - negation.index),
      Math.abs(aiIndex - activity.index),
      Math.abs(negation.index - activity.index),
    );
    return distance <= 120;
  });
}

/** Internal AI assistance is not evidence of a commercial AI pivot by itself. */
function isInternalOnlyAiUse(sentence, term = '') {
  const source = String(sentence ?? '');
  const segments = source.split(/[,;]|\b(?:but|though|however|although|whereas|while|except|unless)\b/i);
  const aiTerm = /\b(?:AI|artificial intelligence|machine learning|large language models?)\b/i;
  return segments.some(segment => {
    const value = segment.trim();
    if (term && !value.toLowerCase().includes(String(term).toLowerCase())) return false;
    if (!value || !aiTerm.test(value) || !INTERNAL_AI_USE.test(value) || EXTERNAL_AI_OFFERING.test(value)) return false;
    const termIndex = value.toLowerCase().indexOf(String(term ?? '').toLowerCase());
    const aiIndex = termIndex >= 0 ? termIndex : value.search(aiTerm);
    const internal = value.match(INTERNAL_AI_USE);
    return aiIndex >= 0 && internal && Math.abs(aiIndex - internal.index) <= 140;
  });
}

function sentenceAt(text, index, length) {
  const isBoundary = match => {
    if (match[0] !== '.') return true;
    const preceding = text.slice(Math.max(0, match.index - 8), match.index + 1);
    return !/\b(?:Inc|Corp|Co|Ltd|LLC|PLC|LP|Mr|Ms|Dr|St)\.$/i.test(preceding);
  };
  const boundaries = [...text.matchAll(/[.!?;]/g)].filter(isBoundary).map(match => match.index);
  const left = (boundaries.filter(position => position < index).at(-1) ?? -1) + 1;
  const right = boundaries.find(position => position >= index + length) ?? text.length;
  return text.slice(left, right).trim();
}

function evidenceSentence(text, term = '') {
  const value = String(text ?? '');
  if (term) {
    const index = value.toLowerCase().indexOf(String(term).toLowerCase());
    if (index >= 0) return sentenceAt(value, index, String(term).length);
  }
  return value;
}

function evidenceClause(sentence, term = '') {
  const value = String(sentence ?? '');
  // Keep an AI statement from borrowing an unrelated issuer action elsewhere
  // in the same sentence, such as announcing an AI strategy and then buying
  // an unrelated business. Coordinated phrases like "products and services"
  // remain usable. Split "and/then" only when it starts another action clause.
  const actionStart = /^(?:(?:(?:the company|the issuer|we|it)\s+)?(?:(?:will|plans?\s+to|expects?\s+to|intends?\s+to)\s+)?(?:launch(?:ed|es|ing)?|introduc(?:ed|es|ing)|deploy(?:ed|s|ing)?|develop(?:ed|s|ing)?|build|built|open(?:ed|s|ing)?|commission(?:ed|s|ing)?|operat(?:ed|es|ing)|provid(?:ed|es|e|ing)|offer(?:ed|s|ing)?|sell|sells|sold|generat(?:ed|es|ing)|recogniz(?:ed|es|ing)|secur(?:ed|es|ing)|sign(?:ed|s|ing)|acquir(?:ed|es|ing)|invest(?:ed|s|ing)|licens(?:ed|es|ing)|manufactur(?:ed|es|ing)|produc(?:ed|es|ing)|integrat(?:ed|es|ing)|releas(?:ed|es|ing)|start(?:ed|s|ing)?|began|commenc(?:ed|es|ing)|commercializ(?:ed|es|ing)|contract(?:ed|s|ing)|receiv(?:ed|es|ing)|install(?:ed|s|ing)|deliver(?:ed|s|ing)|us(?:e|es|ed|ing)))\b/i;
  const separators = /;|,?\s*\b(?:but|though|however|although|whereas|while|except|unless)\b\s*|,?\s*\b(?:then|and)\b\s*/gi;
  const clauses = [];
  let clauseStart = 0;
  for (const separator of value.matchAll(separators)) {
    const nextClauseStart = separator.index + separator[0].length;
    const isActionCoordination = /\b(?:then|and)\b/i.test(separator[0]);
    if (isActionCoordination && !actionStart.test(value.slice(nextClauseStart))) continue;
    clauses.push(value.slice(clauseStart, separator.index));
    clauseStart = nextClauseStart;
  }
  clauses.push(value.slice(clauseStart));
  return clauses.find(clause => !term || clause.toLowerCase().includes(String(term).toLowerCase()))?.trim() ?? value;
}

function isBiographySentence(text) {
  return BIOGRAPHY_CONTEXT.test(String(text ?? '')) || BIOGRAPHY_ROLE_CONTEXT.test(String(text ?? ''));
}

export function isLikelyBiographyEvidence(text, term = '') {
  return isBiographySentence(evidenceSentence(text, term));
}

const EVIDENCE_STOPWORDS = new Set([
  'about', 'after', 'also', 'among', 'been', 'being', 'company', 'companies', 'could', 'during',
  'each', 'from', 'have', 'into', 'more', 'most', 'other', 'over', 'their', 'there', 'these',
  'they', 'this', 'those', 'through', 'under', 'upon', 'what', 'when', 'where', 'which', 'while',
  'with', 'within', 'without', 'would', 'shall', 'should', 'will', 'than', 'then', 'were', 'your',
  'artificial', 'intelligence', 'generative', 'plans', 'plan', 'planned', 'expects', 'expected',
  'believes', 'believe', 'intends', 'intended', 'proposes', 'proposed', 'seeks', 'seek', 'may',
  'might', 'must', 'can', 'continue', 'continues', 'continued', 'including', 'include', 'includes',
  'following', 'related', 'based', 'using', 'used', 'currently', 'currently', 'new', 'business',
]);

function evidenceTokens(hit) {
  return new Set(String(hit.sentence ?? hit.context ?? '').toLowerCase().match(/[a-z][a-z0-9-]{2,}/g)
    ?.map(token => token.replaceAll('-', ''))
    .filter(token => token.length >= 4 && !EVIDENCE_STOPWORDS.has(token)) ?? []);
}

/** Find a substantive new AI-business phrase, even when the total hit count is unchanged. */
export function novelAiEvidence(currentHits, priorHits) {
  const substantiveCurrent = (currentHits ?? []).filter(isOperatingEvidence);
  const substantivePrior = priorHits === null ? null : (priorHits ?? []).filter(isOperatingEvidence);
  if (!substantiveCurrent.length || substantivePrior === null) return [];
  if (!substantivePrior.length) return substantiveCurrent;
  const prior = substantivePrior.map(evidenceTokens).filter(tokens => tokens.size >= 4);
  return substantiveCurrent.filter(hit => {
    const tokens = evidenceTokens(hit);
    if (tokens.size < 4) return false;
    let bestSimilarity = 0;
    let mostNovel = tokens.size;
    for (const previous of prior) {
      const shared = [...tokens].filter(token => previous.has(token)).length;
      const union = new Set([...tokens, ...previous]).size;
      const similarity = union ? shared / union : 0;
      if (similarity > bestSimilarity) bestSimilarity = similarity;
      mostNovel = Math.min(mostNovel, tokens.size - shared);
    }
    return mostNovel >= 3 && bestSimilarity < 0.55;
  });
}

function isOperatingEvidence(hit) {
  return hit?.evidenceClass === 'operating-disclosure' || hit?.evidenceClass === 'planned-operating-disclosure';
}

/** Revalidate saved snippets whenever the classifier changes. Old feed rows can outlive their original screen. */
export function revalidateRetainedLeads(leads) {
  return (leads ?? []).flatMap(item => {
    const savedEvidence = Array.isArray(item.evidence) ? item.evidence : [];
    const evidence = savedEvidence.flatMap(hit => {
      const evidenceClass = classifyAiEvidence(hit?.text, hit?.term);
      return evidenceClass === 'operating-disclosure' || evidenceClass === 'planned-operating-disclosure'
        ? [{...hit, evidenceClass}]
        : [];
    });
    const verifiedAiNameChange = item.leadType === 'ai-name-change'
      && item.legalNameChange?.newName
      && hasAiBranding(item.legalNameChange.newName);
    if (!evidence.length && !verifiedAiNameChange) return [];
    return [{...item, evidence, reviewStatus: 'provisional saved excerpt; full filing context has not been re-fetched'}];
  });
}

/** Recheck older saved leads against the whole SEC filing before retaining them as current leads. */
export async function revalidateRetainedLeadsFromSEC(leads, userAgent, submissionsCache) {
  const retained = [];
  const archived = [];
  const classifierVersion = '2026-10-18.3';
  for (const item of leads ?? []) {
    if (item.fullFilingClassifierVersion === classifierVersion) {
      if (item.archiveReason) archived.push(item);
      else retained.push(item);
      continue;
    }
    if (!/^https:\/\/www\.sec\.gov\/Archives\//i.test(String(item.filingUrl || '')) || !item.form || !item.cik || !item.accession) {
      const provisional = {...item, reviewStatus: 'provisional; SEC filing link or identity is incomplete'};
      if (item.archiveReason) archived.push(provisional);
      else retained.push(provisional);
      continue;
    }
    try {
      const filing = await secFetch(item.filingUrl, userAgent);
      if (filing.status !== 200) throw new Error(`SEC filing returned HTTP ${filing.status}`);
      const docs = relevantDocuments(filing.body, item.form);
      const sourceDocs = docs.length ? docs : [{type: item.form, text: plainText(filing.body)}];
      const aiHits = sourceDocs.filter(doc => !isLegalNameExhibit(doc))
        .flatMap(doc => analyzeText(doc.text).map(hit => ({...hit, documentType: doc.type})));
      let priorHits = null;
      try {
        const row = {cik: String(item.cik).replace(/^0+/, ''), accession: item.accession, filed: item.filingDate, form: item.form};
        const prior = await previousSameForm(row, userAgent, submissionsCache);
        if (prior) {
          const priorUrl = `${SEC}/Archives/edgar/data/${Number(row.cik)}/${prior.accession.replaceAll('-', '')}/${prior.accession}.txt`;
          const priorResponse = await secFetch(priorUrl, userAgent);
          if (priorResponse.status === 200) {
            const priorDocs = relevantDocuments(priorResponse.body, item.form);
            priorHits = (priorDocs.length ? priorDocs : [{type: item.form, text: plainText(priorResponse.body)}])
              .filter(doc => !isLegalNameExhibit(doc))
              .flatMap(doc => analyzeText(doc.text).map(hit => ({...hit, documentType: doc.type})));
          }
        }
      } catch (error) {
        console.warn(`Retained lead prior filing comparison unavailable for ${item.cik}: ${error.message}`);
      }
      const aiLabel = aiDeltaLabel(aiHits, priorHits);
      const legalNameChange = item.legalNameChange ?? null;
      const leadType = aiPivotLeadType(legalNameChange, aiLabel);
      const reviewedAt = new Date().toISOString();
      if (!leadType) {
        archived.push({...item, evidence: snippets(aiHits), reviewStatus: 'archived after full filing recheck', archiveReason: 'Current classifier found no new issuer operating AI evidence or AI-branded legal name change in the full filing.', fullFilingReviewedAt: reviewedAt, fullFilingClassifierVersion: classifierVersion});
        continue;
      }
      const reviewed = {...item, leadType, label: [legalNameChange ? `SEC submissions record a legal name change from ${legalNameChange.oldName} to ${legalNameChange.newName}. This is a naming signal, not proof of operating AI activity.` : '', aiLabel].filter(Boolean).join(' '), priorSameFormAiMentions: priorHits?.length ?? null, currentAiMentions: aiHits.length, evidence: snippets(aiHits), reviewStatus: priorHits === null && aiHits.length ? 'full SEC filing screened; prior same-form comparison unavailable; human review required' : 'full SEC filing rechecked; human review required', fullFilingReviewedAt: reviewedAt, fullFilingClassifierVersion: classifierVersion};
      if (item.archiveReason) {
        archived.push({...reviewed, reviewStatus: 'archived; full SEC filing rechecked; existing archive status preserved'});
      } else retained.push(reviewed);
    } catch (error) {
      const provisional = {...item, reviewStatus: 'provisional; full SEC filing recheck failed', revalidationError: String(error.message ?? error).slice(0, 240)};
      if (item.archiveReason) archived.push(provisional);
      else retained.push(provisional);
    }
  }
  return {retained, archived};
}

export function isNameChangeLead(text, form) {
  if (!['8-K', '6-K'].includes(form)) return false;
  const normalized = String(text ?? '').replace(/\s+/g, ' ');
  const hasItem503 = form === '8-K' && /item\s+5\.03\b/i.test(normalized);
  NAME_CHANGE.lastIndex = 0;
  const positive = normalized
    .replace(/\b(?:no|not|never|did not|does not|has not|will not|hasn't|didn't|doesn't|won't)\s+(?:change|changed|changing)\s+(?:its\s+)?(?:corporate\s+)?name\b/gi, ' ')
    .replace(/\bno\s+(?:corporate\s+)?name\s+change\b/gi, ' ');
  NAME_CHANGE.lastIndex = 0;
  const hasNameLanguage = NAME_CHANGE.test(positive);
  // Domestic issuers normally identify name changes under Form 8-K Item 5.03.
  // Foreign private issuers report on Form 6-K and do not use that item number,
  // so require explicit name-change wording; submissions history later verifies
  // the actual old/new names and an effective date near the filing.
  return hasNameLanguage && (hasItem503 || (form === '6-K' && NAME_CHANGE_EXPLICIT.test(positive)));
}

export function parseTickerExchange(payload) {
  const fields = Array.isArray(payload?.fields) ? payload.fields : [];
  const data = Array.isArray(payload?.data) ? payload.data : [];
  return data.flatMap(row => {
    const record = Array.isArray(row)
      ? Object.fromEntries(fields.map((field, index) => [field, row[index]]))
      : row;
    const cik = String(record?.cik ?? '').replace(/^0+/, '').padStart(10, '0');
    const ticker = String(record?.ticker ?? '').trim();
    if (!/^\d{10}$/.test(cik) || !ticker) return [];
    return [{cik, name: String(record.name ?? '').trim(), ticker, exchange: String(record.exchange ?? '').trim()}];
  });
}

export function attachListedIssuer(rows, tickerRows) {
  const byCik = new Map();
  for (const item of tickerRows) {
    if (!byCik.has(item.cik)) byCik.set(item.cik, []);
    byCik.get(item.cik).push(item);
  }
  return rows.map(row => {
    const matches = byCik.get(String(row.cik).padStart(10, '0'));
    if (!matches?.length) return {
      ...row,
      ticker: null,
      exchange: null,
      mappedCompany: null,
      issuerCoverage: 'No match in the current SEC ticker and exchange association file; issuer is identified by daily-index name and CIK.',
    };
    return {
      ...row,
      ticker: [...new Set(matches.map(item => item.ticker))].join(', '),
      exchange: [...new Set(matches.map(item => item.exchange).filter(Boolean))].join(', '),
      mappedCompany: matches[0].name,
      issuerCoverage: 'Matched to the current SEC ticker and exchange association file.',
    };
  });
}

function parseIndexRecords(text) {
  const rows = String(text ?? '').split(/\r?\n/);
  const header = rows.findIndex(line => /^CIK\|Company Name\|Form Type\|Date Filed\|File ?Name$/i.test(line.trim()));
  if (header < 0) throw new Error('SEC master index header was not found');
  return rows.slice(header + 1).flatMap(line => {
    const parts = line.split('|');
    if (parts.length !== 5) return [];
    const [cik, company, form, rawFiled, filename] = parts.map(part => part.trim());
    if (!/^\d+$/.test(cik) || !company || !form || !filename.startsWith('edgar/data/')) return [];
    const filed = /^\d{8}$/.test(rawFiled)
      ? `${rawFiled.slice(0, 4)}-${rawFiled.slice(4, 6)}-${rawFiled.slice(6, 8)}`
      : rawFiled;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(filed)) return [];
    const accessionRaw = filename.match(/(?:^|\/)(\d{10}-\d{2}-\d{6})(?:\.txt)?$/i)?.[1]
      ?? filename.match(/\/(\d{18})\//)?.[1];
    const accession = normalizeAccession(accessionRaw);
    if (!accession) return [];
    return [{ cik: String(cik).replace(/^0+/, '').padStart(10, '0'), company, form, filed, filename, accession }];
  });
}

export function parseMasterIndex(text) {
  return parseIndexRecords(text).filter(row => ELIGIBLE_FORMS.has(row.form));
}

function normalizeAccession(value) {
  const digits = String(value ?? '').replace(/\D/g, '');
  if (!/^\d{18}$/.test(digits)) return '';
  return `${digits.slice(0, 10)}-${digits.slice(10, 12)}-${digits.slice(12)}`;
}

export function relevantDocuments(raw, form) {
  const documents = [];
  for (const match of String(raw ?? '').matchAll(/<DOCUMENT>([\s\S]*?)<\/DOCUMENT>/gi)) {
    const block = match[1];
    const type = block.match(/<TYPE>\s*([^\r\n<]+)/i)?.[1]?.trim() ?? '';
    const body = block.match(/<TEXT>([\s\S]*?)<\/TEXT>/i)?.[1] ?? '';
    if (!body) continue;
    if (type.toUpperCase() === form.toUpperCase() || /^EX-99(?:\.\d+)?$/i.test(type) || /^EX-3\.[12]$/i.test(type)) {
      documents.push({ type: type.toUpperCase(), text: plainText(body) });
    }
  }
  return documents;
}

export function isLegalNameExhibit(document) {
  return /^EX-3\.[12]$/i.test(String(document?.type ?? ''));
}

function dateString(date) { return date.toISOString().slice(0, 10); }
function addCalendarDays(day, amount) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return dateString(date);
}
function dateInTimeZone(date, timeZone = SEC_TIME_ZONE) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}
function weekdayOf(day) { return new Date(`${day}T00:00:00Z`).getUTCDay(); }
function observedFixedHoliday(year, month, day) {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCDay() === 6) date.setUTCDate(date.getUTCDate() - 1);
  if (date.getUTCDay() === 0) date.setUTCDate(date.getUTCDate() + 1);
  return dateString(date);
}
function nthWeekdayOfMonth(year, month, weekday, nth) {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const delta = (weekday - first.getUTCDay() + 7) % 7;
  return dateString(new Date(Date.UTC(year, month - 1, 1 + delta + 7 * (nth - 1))));
}
function lastWeekdayOfMonth(year, month, weekday) {
  const last = new Date(Date.UTC(year, month, 0));
  const delta = (last.getUTCDay() - weekday + 7) % 7;
  last.setUTCDate(last.getUTCDate() - delta);
  return dateString(last);
}
export function secFederalHolidays(year) {
  return new Set([
    observedFixedHoliday(year, 1, 1),
    nthWeekdayOfMonth(year, 1, 1, 3),
    nthWeekdayOfMonth(year, 2, 1, 3),
    lastWeekdayOfMonth(year, 5, 1),
    observedFixedHoliday(year, 6, 19),
    observedFixedHoliday(year, 7, 4),
    nthWeekdayOfMonth(year, 9, 1, 1),
    nthWeekdayOfMonth(year, 10, 1, 2),
    observedFixedHoliday(year, 11, 11),
    nthWeekdayOfMonth(year, 11, 4, 4),
    observedFixedHoliday(year, 12, 25),
  ]);
}
export function expectedIndexSkipReason(day, currentEasternDate) {
  const weekday = weekdayOf(day);
  if (weekday === 0 || weekday === 6) return 'weekend';
  const year = Number(day.slice(0, 4));
  if (secFederalHolidays(year).has(day) || secFederalHolidays(year - 1).has(day) || secFederalHolidays(year + 1).has(day)) return 'SEC federal holiday';
  if (day === currentEasternDate) return 'current ET date; daily index is published after the filing day closes';
  return null;
}
function qtr(date) { return Math.ceil((date.getUTCMonth() + 1) / 3); }
function submissionUrl(cik) { return `${DATA}/submissions/CIK${String(cik).padStart(10, '0')}.json`; }
function filingUrl(filename) { return `${SEC}/Archives/${filename}`; }
function dailyIndexUrl(day) {
  const d = new Date(`${day}T00:00:00Z`);
  return `${SEC}/Archives/edgar/daily-index/${d.getUTCFullYear()}/QTR${qtr(d)}/master.${day.replaceAll('-', '')}.idx`;
}
function fullIndexUrl(day) {
  const d = new Date(`${day}T00:00:00Z`);
  return `${SEC}/Archives/edgar/full-index/${d.getUTCFullYear()}/QTR${qtr(d)}/master.idx`;
}

async function loadIndexDay(day, request, quarterCache) {
  const dailyUrl = dailyIndexUrl(day);
  const response = await request(dailyUrl);
  const dailyFailure = response.status === 200
    ? 'daily index did not contain records for this date'
    : `daily index HTTP ${response.status}`;
  if (response.status === 200) {
    // Reject a wrong/stale day or a header-only file instead of silently
    // treating it as an empty day. Non-eligible forms still prove coverage.
    const rows = parseIndexRecords(response.body).filter(row => row.filed === day);
    if (rows.length) {
      return {rows: rows.filter(row => ELIGIBLE_FORMS.has(row.form)), source: 'daily-master', sourceUrl: dailyUrl};
    }
  } else if (response.status !== 404 && response.status !== 403) {
    // Do not switch routes on a rate-limit or explicit access restriction.
    throw new Error(dailyFailure);
  } else if (response.status === 403 && !/<Code>\s*(?:AccessDenied|NoSuchKey)\s*<\/Code>/i.test(response.body)) {
    throw new Error(`${dailyFailure}; SEC access restriction`);
  }
  // The SEC's own quarterly master index bridges the daily files. Fetch it
  // once per quarter per run and count a missing day only if records prove it.
  const sourceUrl = fullIndexUrl(day);
  if (!quarterCache.has(sourceUrl)) {
    quarterCache.set(sourceUrl, (async () => {
      const fallback = await request(sourceUrl);
      if (fallback.status !== 200) throw new Error(`full index HTTP ${fallback.status}`);
      const dates = new Map();
      for (const row of parseIndexRecords(fallback.body)) {
        if (!dates.has(row.filed)) dates.set(row.filed, []);
        if (ELIGIBLE_FORMS.has(row.form)) dates.get(row.filed).push(row);
      }
      return dates;
    })());
  }
  let dates;
  try {
    dates = await quarterCache.get(sourceUrl);
  } catch (error) {
    throw new Error(`${dailyFailure}; ${error.message}`);
  }
  if (!dates.has(day)) throw new Error(`${dailyFailure}; full index has no records for this date yet`);
  return {rows: dates.get(day), source: 'quarterly-master', sourceUrl};
}
function fullSubmissionUrl(row) {
  const noHyphens = row.accession.replaceAll('-', '');
  return `${SEC}/Archives/edgar/data/${Number(row.cik)}/${noHyphens}/${row.accession}.txt`;
}

const delay = ms => new Promise(resolveDelay => setTimeout(resolveDelay, ms));
let lastRequestAt = 0;
async function secFetch(url, userAgent) {
  const spacing = 220;
  const wait = Math.max(0, spacing - (Date.now() - lastRequestAt));
  if (wait) await delay(wait);
  lastRequestAt = Date.now();
  for (let attempt = 0; attempt < 4; attempt++) {
    const response = await fetch(url, {
      headers: { 'User-Agent': userAgent, 'Accept-Encoding': 'gzip, deflate', 'Host': new URL(url).host },
      signal: AbortSignal.timeout(45000),
    });
    if (response.ok) return { status: response.status, body: await response.text() };
    if (response.status === 404) return { status: 404, body: '' };
    if (response.status === 403 && url.includes('/Archives/edgar/daily-index/')) {
      return { status: response.status, body: await response.text() };
    }
    if (![429, 500, 502, 503, 504].includes(response.status)) throw new Error(`SEC request failed (${response.status}) for ${url}`);
    if (attempt === 3) throw new Error(`SEC request exhausted retries (${response.status}) for ${url}`);
    const retryAfter = Number(response.headers.get('retry-after'));
    await delay(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 1500 * (attempt + 1));
  }
  throw new Error(`SEC request failed for ${url}`);
}

function entriesFromSubmissions(data, beforeAccession) {
  const recent = data?.filings?.recent;
  if (!recent?.accessionNumber) return [];
  const result = [];
  for (let i = 0; i < recent.accessionNumber.length; i++) {
    const accession = recent.accessionNumber[i];
    if (accession === beforeAccession) continue;
    const form = recent.form[i];
    if (!ELIGIBLE_FORMS.has(form)) continue;
    result.push({ accession, form, filed: recent.filingDate[i], primaryDocument: recent.primaryDocument[i] });
  }
  return result;
}

/**
 * Resolve a recent legal-name transition from the SEC's CIK submissions
 * history. `formerNames` is the source of the prior legal name and its
 * effective date; the following historical name, or current `name`, supplies
 * the new legal name. Filing language is only corroboration for this result.
 */
export function legalNameChangeFromSubmissions(data, filed, cik) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(filed ?? ''))) return null;
  const currentName = String(data?.name ?? '').trim();
  const formerNames = Array.isArray(data?.formerNames) ? data.formerNames : [];
  const history = formerNames.flatMap(record => {
    const name = String(record?.name ?? '').trim();
    const from = String(record?.from ?? '').trim();
    const to = String(record?.to ?? '').trim();
    if (!name || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return [];
    return [{ name, from: /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : '', to }];
  }).sort((a, b) => (a.from || a.to).localeCompare(b.from || b.to) || a.to.localeCompare(b.to));
  const filingTime = Date.parse(`${filed}T00:00:00Z`);
  const nearby = history.map((record, index) => ({
    ...record,
    index,
    distanceDays: Math.abs(Date.parse(`${record.to}T00:00:00Z`) - filingTime) / 86400000,
  })).filter(record => record.distanceDays <= 45)
    .sort((a, b) => a.distanceDays - b.distanceDays || b.to.localeCompare(a.to));
  for (const prior of nearby) {
    const nextHistoricalName = history.slice(prior.index + 1).find(record =>
      record.name.toLocaleLowerCase() !== prior.name.toLocaleLowerCase()
      && (!record.from || record.from >= prior.to));
    const newName = String(nextHistoricalName?.name ?? currentName).trim();
    if (!newName || newName.toLocaleLowerCase() === prior.name.toLocaleLowerCase()) continue;
    const normalizedCik = String(cik ?? '').replace(/\D/g, '').padStart(10, '0');
    if (!/^\d{10}$/.test(normalizedCik)) return null;
    return {
      oldName: prior.name,
      newName,
      effectiveDate: prior.to,
      source: 'SEC submissions formerNames history and current name',
      sourceUrl: submissionUrl(normalizedCik),
    };
  }
  return null;
}

async function submissionsForCik(cik, userAgent, cache) {
  const key = String(cik).padStart(10, '0');
  if (cache.has(key)) return cache.get(key);
  const response = await secFetch(submissionUrl(key), userAgent);
  const data = response.status === 404 ? null : JSON.parse(response.body);
  cache.set(key, data);
  return data;
}

export function aiDeltaLabel(currentHits, priorHits) {
  currentHits = (currentHits ?? []).filter(isOperatingEvidence);
  priorHits = priorHits === null ? null : (priorHits ?? []).filter(isOperatingEvidence);
  if (!currentHits.length) return '';
  if (priorHits === null) return 'AI operating-disclosure lead; prior filing comparison unavailable';
  if (priorHits.length === 0) return 'AI operating disclosure first detected versus prior same-form filing';
  const newPhrases = novelAiEvidence(currentHits, priorHits);
  if (newPhrases.length) return `New AI operating-disclosure wording versus prior same-form filing (${newPhrases.length} distinct phrase${newPhrases.length === 1 ? '' : 's'})`;
  if (currentHits.length >= Math.max(3, priorHits.length * 2)) return `AI operating-disclosure mentions increased (${priorHits.length} to ${currentHits.length}) versus prior same-form filing`;
  return '';
}

export function hasAiBranding(name) {
  return /\b(?:AI|artificial intelligence|machine learning|generative AI)\b/i.test(String(name ?? ''));
}

/** Retain AI-branded legal renames separately from AI-language filing leads. */
export function aiPivotLeadType(legalNameChange, aiLabel) {
  const aiNameChange = Boolean(legalNameChange && hasAiBranding(legalNameChange.newName));
  const comparisonUnavailable = /prior filing comparison unavailable/i.test(String(aiLabel || ''));
  const evidenceOfChange = /(?:first detected|new AI[- ](?:operating-disclosure|business) wording|mentions increased)/i.test(String(aiLabel || ''));
  if (!evidenceOfChange && !aiNameChange && !comparisonUnavailable) return null;
  if (comparisonUnavailable && !evidenceOfChange && !aiNameChange) return 'ai-language-review';
  if (aiNameChange && !evidenceOfChange) return 'ai-name-change';
  return legalNameChange ? 'name-change-and-ai-language' : 'ai-language-change';
}

function snippets(hits, max = 3) {
  const seen = new Set();
  return hits.filter(hit => {
    const compact = hit.context.slice(0, 180);
    if (seen.has(compact)) return false;
    seen.add(compact);
    return true;
  }).slice(0, max).map(hit => ({
    term: hit.term,
    text: hit.context.slice(0, 360),
    evidenceClass: hit.evidenceClass,
    documentType: hit.documentType ?? null,
    reviewCues: reviewCues(hit.sentence ?? hit.context),
  }));
}

/** Filing-word cues for triage only. They do not establish the AI business has these attributes. */
export function reviewCues(text) {
  const source = String(text ?? '');
  const cues = [];
  if (/\b(?:revenue|sales|gross profit|gross margin|operating income|segment results)\b/i.test(source)) cues.push('financial-results wording');
  if (/\b(?:customer|contract|agreement|purchase order|bookings|backlog|offtake)\b/i.test(source)) cues.push('customer or contract wording');
  if (/\b(?:facility|data cent(?:er|re)|construction|commission(?:ed|ing)?|capacity|MW|GPU|deployed|production)\b/i.test(source)) cues.push('asset, capacity, or deployment wording');
  if (/\b(?:financing|funding|capital raise|offering|dilution|shares|cash burn|liquidity)\b/i.test(source)) cues.push('funding or dilution wording');
  if (/\b(?:may|might|could|expect(?:s|ed|ing)?|plans?|planned|intends?|intended|propos(?:e|es|ed|ing)|seek(?:s|ing)?|potential|subject to)\b/i.test(source)) cues.push('forward-looking wording');
  return cues;
}

function companyFactRows(companyFacts, taxonomy, concepts, cutoffDate, periodType = 'duration') {
  const namespace = companyFacts?.facts?.[taxonomy];
  if (!namespace) return [];
  const rows = [];
  concepts.forEach((tag, tagPriority) => {
    const fact = namespace[tag];
    if (!fact?.units) return;
    Object.entries(fact.units).forEach(([unit, entries]) => {
      (Array.isArray(entries) ? entries : []).forEach(entry => {
        if (entry.val === null || entry.val === undefined || String(entry.val).trim() === '' || !Number.isFinite(Number(entry.val)) || !/^\d{4}-\d{2}-\d{2}$/.test(String(entry.end ?? '')) || !/^\d{4}-\d{2}-\d{2}$/.test(String(entry.filed ?? '')) || entry.filed > cutoffDate || entry.end > cutoffDate) return;
        const start = String(entry.start ?? '');
        const durationDays = start ? (Date.parse(`${entry.end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000 + 1 : 0;
        if (periodType === 'duration' && (!start || durationDays < 28 || durationDays > 400)) return;
        if (periodType === 'instant' && start) return;
        rows.push({taxonomy, tag, tagPriority, unit, value: Number(entry.val), start, end: entry.end, durationDays, filed: entry.filed, form: String(entry.form ?? ''), accession: String(entry.accn ?? '')});
      });
    });
  });
  return rows;
}

/** Build a filing-as-of bridge from standardized, entity-wide XBRL facts only. */
export function operatingBridgeFromCompanyFacts(companyFacts, cutoffDate, cik) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(cutoffDate ?? ''))) return null;
  const revenues = Object.entries(OPERATING_FACTS).flatMap(([taxonomy, concepts]) => companyFactRows(companyFacts, taxonomy, concepts.revenue, cutoffDate));
  if (!revenues.length) return null;
  revenues.sort((a, b) => b.end.localeCompare(a.end) || a.durationDays - b.durationDays || a.tagPriority - b.tagPriority || b.filed.localeCompare(a.filed));
  const revenue = revenues[0];
  // If the same revenue concept and period is presented in multiple currencies,
  // use USD when reported. Otherwise withhold the bridge rather than guess.
  const sameRevenueFacts = revenues.filter(x => x.taxonomy === revenue.taxonomy && x.tag === revenue.tag && x.start === revenue.start && x.end === revenue.end);
  const units = [...new Set(sameRevenueFacts.map(x => x.unit))];
  if (units.length > 1) {
    if (units.includes('USD')) revenue.unit = 'USD';
    else return null;
  }
  const metricFact = (metric, concepts, selectedRevenue, periodType = 'duration') => {
    const rows = companyFactRows(companyFacts, revenue.taxonomy, concepts, cutoffDate, periodType)
      .filter(x => (periodType === 'instant' ? !x.start && x.end === selectedRevenue.end : x.start === selectedRevenue.start && x.end === selectedRevenue.end) && x.unit === selectedRevenue.unit)
      .sort((a, b) => a.tagPriority - b.tagPriority || b.filed.localeCompare(a.filed));
    if (!rows.length) return null;
    const chosen = rows[0];
    return {metric, value: chosen.value, taxonomy: chosen.taxonomy, tag: chosen.tag, unit: chosen.unit, periodStart: chosen.start, periodEnd: chosen.end, filed: chosen.filed, form: chosen.form, accession: chosen.accession, sourceUrl: factFilingUrl(cik, chosen.accession)};
  };
  const factsForPeriod = selectedRevenue => {
    const selected = {};
    for (const [metric, concepts] of Object.entries(OPERATING_FACTS[selectedRevenue.taxonomy])) selected[metric] = metricFact(metric, concepts, selectedRevenue);
    for (const [metric, concepts] of Object.entries(INSTANT_FACTS[selectedRevenue.taxonomy] ?? {})) selected[metric] = metricFact(metric, concepts, selectedRevenue, 'instant');
    return selected;
  };
  const facts = factsForPeriod(revenue);
  if (!facts.revenue) return null;
  const marginFor = (periodFacts, numerator) => {
    const item = periodFacts[numerator];
    return item && Number.isFinite(item.value) && periodFacts.revenue?.value !== 0
      ? item.value / periodFacts.revenue.value * 100
      : null;
  };
  const targetDays = (Date.parse(`${revenue.end}T00:00:00Z`) - Date.parse(`${revenue.start}T00:00:00Z`)) / 86400000 + 1;
  const priorYearRevenue = revenues.filter(candidate => {
    if (candidate.taxonomy !== revenue.taxonomy || candidate.unit !== revenue.unit) return false;
    const daysEarlier = (Date.parse(`${revenue.end}T00:00:00Z`) - Date.parse(`${candidate.end}T00:00:00Z`)) / 86400000;
    return daysEarlier >= 350 && daysEarlier <= 380 && Math.abs(candidate.durationDays - targetDays) <= 7;
  }).sort((a, b) =>
    Number(a.tag !== revenue.tag) - Number(b.tag !== revenue.tag)
    || Math.abs((Date.parse(`${revenue.end}T00:00:00Z`) - Date.parse(`${a.end}T00:00:00Z`)) / 86400000 - 365)
      - Math.abs((Date.parse(`${revenue.end}T00:00:00Z`) - Date.parse(`${b.end}T00:00:00Z`)) / 86400000 - 365)
    || Math.abs(a.durationDays - targetDays) - Math.abs(b.durationDays - targetDays)
    || a.tagPriority - b.tagPriority
    || b.filed.localeCompare(a.filed)
  )[0] ?? null;
  const priorYearFacts = priorYearRevenue ? factsForPeriod(priorYearRevenue) : null;
  const metrics = {};
  if (priorYearFacts?.revenue) {
    for (const metric of Object.keys(OPERATING_FACTS[revenue.taxonomy])) {
      const current = facts[metric];
      const prior = priorYearFacts[metric];
      if (!current || !prior) continue;
      metrics[metric] = {
        current: current.value,
        priorYear: prior.value,
        change: current.value - prior.value,
        percentChange: prior.value === 0 ? null : (current.value - prior.value) / Math.abs(prior.value) * 100,
        unit: current.unit,
      };
    }
    for (const metric of Object.keys(INSTANT_FACTS[revenue.taxonomy] ?? {})) {
      const current = facts[metric];
      const prior = priorYearFacts[metric];
      if (!current || !prior) continue;
      metrics[metric] = {
        current: current.value,
        priorYear: prior.value,
        change: current.value - prior.value,
        percentChange: prior.value === 0 ? null : (current.value - prior.value) / Math.abs(prior.value) * 100,
        unit: current.unit,
      };
    }
    for (const [metric, numerator] of [['grossMarginPct', 'grossProfit'], ['operatingMarginPct', 'operatingIncome']]) {
      const current = marginFor(facts, numerator);
      const prior = marginFor(priorYearFacts, numerator);
      if (Number.isFinite(current) && Number.isFinite(prior)) {
        metrics[metric] = {current, priorYear: prior, changePercentagePoints: current - prior, unit: 'percentage points'};
      }
    }
  }
  return {
    asOfDate: cutoffDate,
    periodStart: revenue.start,
    periodEnd: revenue.end,
    durationDays: revenue.durationDays,
    unit: revenue.unit,
    taxonomy: revenue.taxonomy,
    grossMarginPct: marginFor(facts, 'grossProfit'),
    operatingMarginPct: marginFor(facts, 'operatingIncome'),
    facts,
    priorYearComparison: priorYearFacts?.revenue ? {
      periodStart: priorYearRevenue.start,
      periodEnd: priorYearRevenue.end,
      durationDays: priorYearRevenue.durationDays,
      unit: priorYearRevenue.unit,
      taxonomy: priorYearRevenue.taxonomy,
      facts: priorYearFacts,
      grossMarginPct: marginFor(priorYearFacts, 'grossProfit'),
      operatingMarginPct: marginFor(priorYearFacts, 'operatingIncome'),
      metrics,
    } : null,
  };
}

function factFilingUrl(cik, accession) {
  const normalized = String(accession ?? '').replaceAll('-', '');
  if (!/^\d{10,}$/.test(normalized)) return '';
  return `${SEC}/Archives/edgar/data/${Number(cik)}/${normalized}/${accession}.txt`;
}

async function operatingBridgeForCik(cik, cutoffDate, userAgent, cache) {
  const padded = String(cik).replace(/^0+/, '').padStart(10, '0');
  if (!cache.has(padded)) {
    const response = await secFetch(`${DATA}/api/xbrl/companyfacts/CIK${padded}.json`, userAgent);
    cache.set(padded, response.status === 200 ? JSON.parse(response.body) : null);
  }
  return operatingBridgeFromCompanyFacts(cache.get(padded), cutoffDate, cik);
}

async function previousSameForm(row, userAgent, cache) {
  const data = await submissionsForCik(row.cik, userAgent, cache);
  if (!data) return null;
  const items = entriesFromSubmissions(data, row.accession)
    .filter(item => item.filed < row.filed)
    .sort((a, b) => b.filed.localeCompare(a.filed));
  return items.find(item => item.form === row.form) ?? null;
}

export async function scan(options) {
  const userAgent = options.userAgent;
  if (!userAgent || !/\S+@\S+\.\S+/.test(userAgent)) {
    throw new Error('Set SEC_USER_AGENT to an identifying name plus a real contact email, for example "Field Signals research your.name@example.com".');
  }
  const now = options.now ? new Date(options.now) : new Date();
  const easternToday = dateInTimeZone(now);
  const tickerResponse = await secFetch(TICKER_EXCHANGE_URL, userAgent);
  if (tickerResponse.status !== 200) throw new Error('SEC ticker and exchange map could not be loaded');
  const tickerRows = parseTickerExchange(JSON.parse(tickerResponse.body));
  const seen = new Set((options.feed.checkedAccessions ?? []).map(normalizeAccession).filter(Boolean));
  const filings = new Map();
  const unavailableIndexDays = [];
  const indexCoverage = [];
  let readableIndexDays = 0;
  const quarterCache = new Map();
  for (let offset = options.lookbackDays; offset >= 0; offset--) {
    const dayText = addCalendarDays(easternToday, -offset);
    const expectedSkip = expectedIndexSkipReason(dayText, easternToday);
    if (expectedSkip) {
      indexCoverage.push({date: dayText, status: 'expected-skip', reason: expectedSkip});
      continue;
    }
    try {
      const {rows, source, sourceUrl} = await loadIndexDay(dayText, url => secFetch(url, userAgent), quarterCache);
      readableIndexDays++;
      indexCoverage.push({date: dayText, status: 'readable', source, sourceUrl});
      for (const row of rows) {
        filings.set(row.accession, row);
      }
    } catch (error) {
      unavailableIndexDays.push(dayText);
      indexCoverage.push({date: dayText, status: 'request-failed', reason: String(error.message ?? error).slice(0, 240)});
    }
  }
  if (unavailableIndexDays.length || !readableIndexDays) {
    const failures = indexCoverage.filter(day => day.status === 'request-failed')
      .map(day => `${day.date} (${day.reason})`).join('; ');
    throw new Error(`SEC index coverage is incomplete: ${failures || 'no readable index dates'}; the existing feed was left unchanged.`);
  }

  const candidates = [];
  const checked = [...seen];
  const submissionsCache = new Map();
  const companyFactsCache = new Map();
  const indexedFilings = [...filings.values()].sort((a, b) => a.filed.localeCompare(b.filed) || a.accession.localeCompare(b.accession));
  const mappedFilings = attachListedIssuer(indexedFilings, tickerRows);
  const mappedByCikForCoverage = new Map(tickerRows.map(item => [item.cik, item]));
  const unmatchedFilers = new Map();
  for (const row of indexedFilings) {
    if (mappedByCikForCoverage.has(row.cik)) continue;
    if (!unmatchedFilers.has(row.cik)) unmatchedFilers.set(row.cik, {cik: row.cik, company: row.company, filingCount: 0, forms: new Set(), filingDates: new Set()});
    const filer = unmatchedFilers.get(row.cik);
    filer.filingCount++;
    filer.forms.add(row.form);
    filer.filingDates.add(row.filed);
  }
  const unseenFilings = mappedFilings.filter(row => !seen.has(row.accession));
  const requestedLimit = Number.isInteger(options.maxFilingsToScreen) ? options.maxFilingsToScreen : MAX_FILINGS_TO_SCREEN_PER_SCAN;
  const screeningLimit = Math.max(1, Math.min(MAX_FILINGS_TO_SCREEN_PER_SCAN, requestedLimit));
  // Work oldest-first so a bounded scan can pick up deferred filings on a
  // later run while they remain in the lookback window.
  const sorted = unseenFilings.slice(0, screeningLimit);
  for (const row of sorted) {
    const primaryResponse = await secFetch(fullSubmissionUrl(row), userAgent);
    if (primaryResponse.status === 404) continue;
    checked.push(row.accession);
    const relevant = relevantDocuments(primaryResponse.body, row.form);
    const mainText = relevant.find(doc => doc.type === row.form)?.text ?? plainText(primaryResponse.body);
    const aiHits = relevant.filter(doc => !isLegalNameExhibit(doc))
      .flatMap(doc => analyzeText(doc.text).map(hit => ({ ...hit, documentType: doc.type })));
    const nameEvidence = [mainText, ...relevant.filter(doc => doc.type !== row.form).map(doc => doc.text)].join(' ');
    const nameTextCorroborated = isNameChangeLead(nameEvidence, row.form);
    // Text alone never creates a name-change lead. Confirm both legal names
    // and the date against the SEC's primary CIK submissions history first.
    const submissionData = nameTextCorroborated
      ? await submissionsForCik(row.cik, userAgent, submissionsCache)
      : null;
    const legalNameChange = nameTextCorroborated
      ? legalNameChangeFromSubmissions(submissionData, row.filed, row.cik)
      : null;
    let priorCount = null;
    let priorHits = null;
    let aiLabel = '';
    if (aiHits.length) {
      try {
        const prior = await previousSameForm(row, userAgent, submissionsCache);
        if (prior) {
          const priorUrl = `${SEC}/Archives/edgar/data/${Number(row.cik)}/${prior.accession.replaceAll('-', '')}/${prior.accession}.txt`;
          const priorResponse = await secFetch(priorUrl, userAgent);
          if (priorResponse.status !== 404) {
            const previousDocs = relevantDocuments(priorResponse.body, row.form);
            const priorText = previousDocs.length ? previousDocs.map(doc => doc.text).join(' ') : plainText(priorResponse.body);
            const priorAiDocs = previousDocs.filter(doc => !isLegalNameExhibit(doc));
            priorHits = priorAiDocs.length ? priorAiDocs.flatMap(doc => analyzeText(doc.text)) : analyzeText(priorText);
            priorCount = priorHits.length;
          }
        }
      } catch (error) {
        console.warn(`Prior filing comparison unavailable for ${row.cik}: ${error.message}`);
      }
      aiLabel = aiDeltaLabel(aiHits, priorHits);
    }
    const leadType = aiPivotLeadType(legalNameChange, aiLabel);
    if (!leadType) continue;
    let operatingBridge = null;
    let operatingBridgeStatus = 'No standardized facts available by the filing date';
    try {
      operatingBridge = await operatingBridgeForCik(row.cik, row.filed, userAgent, companyFactsCache);
      if (operatingBridge) operatingBridgeStatus = 'Available';
    } catch (error) {
      operatingBridgeStatus = 'Retry pending';
      console.warn(`CompanyFacts bridge unavailable for ${row.cik}: ${error.message}`);
    }
    candidates.push({
      cik: row.cik,
      company: row.company,
      mappedCompany: row.mappedCompany,
      ticker: row.ticker,
      exchange: row.exchange,
      issuerCoverage: row.issuerCoverage,
      form: row.form,
      filingDate: row.filed,
      accession: row.accession,
      filingUrl: filingUrl(row.filename),
      leadType,
      reviewStatus: aiLabel.includes('comparison unavailable') ? 'full SEC filing screened; prior same-form comparison unavailable; human review required' : 'full SEC filing screened; human review required',
      label: [legalNameChange ? `SEC submissions record a legal name change from ${legalNameChange.oldName} to ${legalNameChange.newName} (history date ${legalNameChange.effectiveDate}). ${hasAiBranding(legalNameChange.newName) ? 'The new name includes AI-related branding. This is a naming signal, not evidence of an operating AI business.' : 'The filing also meets the AI-language screen.'}` : '', aiLabel].filter(Boolean).join(' '),
      legalNameChange: legalNameChange || null,
      nameChangeTextCorroborated: Boolean(legalNameChange),
      priorSameFormAiMentions: priorCount,
      currentAiMentions: aiHits.length,
      evidence: snippets(aiHits),
      operatingBridge,
      operatingBridgeStatus,
      fullFilingReviewedAt: now.toISOString(),
      fullFilingClassifierVersion: '2026-10-18.3',
      reviewedByHuman: false,
    });
  }
  const savedLeads = [...(options.feed.leads ?? []), ...(options.feed.archivedLeads ?? [])];
  const retainedReview = await revalidateRetainedLeadsFromSEC(savedLeads, userAgent, submissionsCache);
  const mappedByCik = new Map();
  for (const item of tickerRows) {
    if (!mappedByCik.has(item.cik)) mappedByCik.set(item.cik, []);
    mappedByCik.get(item.cik).push(item);
  }
  const retained = retainedReview.retained.map(item => {
    const mapped = mappedByCik.get(String(item.cik ?? '').padStart(10, '0'));
    return {
      ...item,
      accession: normalizeAccession(item.accession) || item.accession,
      ...(mapped?.length ? {
        ticker: item.ticker || [...new Set(mapped.map(row => row.ticker))].join(', '),
        exchange: item.exchange || [...new Set(mapped.map(row => row.exchange).filter(Boolean))].join(', '),
        mappedCompany: item.mappedCompany || mapped[0].name,
      } : {}),
    };
  });
  const unique = new Map([...retained, ...candidates].map(item => [item.accession, item]));
  const keepAfter = new Date(now);
  keepAfter.setUTCDate(keepAfter.getUTCDate() - 180);
  const cutoff = dateString(keepAfter);
  const staleLeads = [...unique.values()].filter(item => item.filingDate < cutoff).map(item => ({...item, reviewStatus: 'archived after 180-day active window', archiveReason: 'Moved out of the active feed after 180 days. Original filing and evidence are preserved.'}));
  const leads = [...unique.values()].filter(item => item.filingDate >= cutoff).sort((a, b) => b.filingDate.localeCompare(a.filingDate)).slice(0, 1000);
  const activeAccessions = new Set(leads.map(item => normalizeAccession(item.accession)).filter(Boolean));
  const archivedByAccession = new Map([...(options.feed.archivedLeads ?? []), ...retainedReview.archived, ...staleLeads].map(item => [normalizeAccession(item.accession) || item.accession, item]));
  const archivedLeads = [...archivedByAccession.entries()].filter(([accession]) => !activeAccessions.has(normalizeAccession(accession))).map(([, item]) => item)
    .sort((a, b) => String(b.filingDate || '').localeCompare(String(a.filingDate || '')));
  // Gradually add filing-as-of bridges to saved leads from before this feature.
  // Cap each daily run so old feed history does not create an unbounded SEC burst.
  const pendingBridges = leads.filter(item => !Object.hasOwn(item, 'operatingBridge') || item.operatingBridgeStatus === 'Retry pending' || (item.operatingBridge && !Object.hasOwn(item.operatingBridge, 'priorYearComparison'))).slice(0, 20);
  for (const item of pendingBridges) {
    try {
      item.operatingBridge = await operatingBridgeForCik(item.cik, item.filingDate, userAgent, companyFactsCache);
      item.operatingBridgeStatus = item.operatingBridge ? 'Available' : 'No standardized facts available by the filing date';
    } catch (error) {
      console.warn(`CompanyFacts backfill unavailable for ${item.cik}: ${error.message}`);
    }
  }
  const checkedAccessions = [...new Set(checked)].slice(-15000);
  const unmatchedFilings = [...unmatchedFilers.values()]
    .sort((a, b) => a.company.localeCompare(b.company) || a.cik.localeCompare(b.cik));
  const unmatchedFilerRecords = unmatchedFilings.slice(0, MAX_UNMATCHED_FILERS_REPORTED).map(filer => ({
    ...filer,
    forms: [...filer.forms].sort(),
    filingDates: [...filer.filingDates].sort(),
  }));
  return {
    schemaVersion: 1,
    generatedAt: now.toISOString(),
    coverage: 'Recent SEC reporting issuers with Forms 8-K, 10-K, 10-Q, 6-K, or 20-F found in complete SEC daily or quarterly master indexes. Current tickers and exchanges are attached where the SEC association file has a match; unmatched issuers remain identified by the daily-index company name and CIK. This excludes issuers that do not file with the SEC and non-SEC filing systems.',
    scanWindowStart: addCalendarDays(easternToday, -options.lookbackDays),
    scanWindowEnd: easternToday,
    lastSuccessfulScan: {
      completedAt: now.toISOString(),
      readableIndexDays,
      unavailableIndexDays: [...unavailableIndexDays],
    },
    unavailableIndexDays,
    indexCoverage: {timeZone: SEC_TIME_ZONE, checkedDays: indexCoverage},
    filingUniverse: {
      source: 'SEC EDGAR daily master indexes or verified dates in SEC quarterly master indexes, joined to the SEC company ticker and exchange association file by CIK where available',
      eligibleFilingsInLookback: indexedFilings.length,
      eligibleIssuersInLookback: new Set(indexedFilings.map(row => row.cik)).size,
      issuersMatchedToTickerExchangeFile: new Set(indexedFilings.filter(row => mappedByCikForCoverage.has(row.cik)).map(row => row.cik)).size,
      unmatchedIssuersInLookback: unmatchedFilers.size,
      unmatchedFilers: unmatchedFilerRecords,
      unmatchedFilersOmittedFromList: Math.max(0, unmatchedFilings.length - unmatchedFilerRecords.length),
      filingsSelectedForScreen: sorted.length,
      filingsDeferredByPerScanCap: Math.max(0, unseenFilings.length - sorted.length),
      deferredPolicy: 'Deferred filings remain eligible on subsequent scans while they remain inside the configured lookback. A volume backlog larger than the lookback window can age out and is visible in these counts.',
      perScanFilingCap: screeningLimit,
      unmatchedFilingsSelectedForScreen: sorted.filter(row => !row.ticker).length,
    },
    sources: ['https://www.sec.gov/Archives/edgar/daily-index/', 'https://www.sec.gov/Archives/edgar/full-index/', 'https://data.sec.gov/submissions/', TICKER_EXCHANGE_URL],
    leads,
    archivedLeads,
    checkedAccessions,
    ...(options.feed.qualityReview ? {qualityReview: options.feed.qualityReview} : {}),
  };
}

export function selfTest() {
  const index = 'CIK|Company Name|Form Type|Date Filed|Filename\n--------------------------------------------------------------------------------\n100|Example Corp|8-K|2026-10-11|edgar/data/100/000000010026000123/form8-k.htm\n101|Other|S-1|2026-10-11|edgar/data/101/000000010126000001/s1.htm';
  const parsed = parseMasterIndex(index);
  if (parsed.length !== 1 || parsed[0].accession !== '0000000100-26-000123') throw new Error('legacy master index parser self-test failed');
  const currentIndex = 'Description: Daily Index of EDGAR Dissemination Feed\nLast Data Received: Oct 9, 2026\n\nCIK|Company Name|Form Type|Date Filed|File Name\n--------------------------------------------------------------------------------\n1000275|ROYAL BANK OF CANADA|6-K|20261009|edgar/data/1000275/0000950103-26-015425.txt';
  const currentParsed = parseMasterIndex(currentIndex);
  if (currentParsed.length !== 1 || currentParsed[0].accession !== '0000950103-26-015425' || currentParsed[0].filed !== '2026-10-09') throw new Error('current SEC daily index parser self-test failed');
  const text = plainText('<html><body>Item 5.03 Amendments. The Company changed its name from Old Co to New Co.</body></html>');
  if (!isNameChangeLead(text, '8-K') || isNameChangeLead(text, '10-Q')) throw new Error('name-change screen self-test failed');
  if (isNameChangeLead('Item 5.03. There will be no name change.', '8-K')) throw new Error('negated name-change language self-test failed');
  if (!isNameChangeLead('Item 5.03. See attached name change from Old Co to New Co.', '8-K')) throw new Error('exhibit name-change language self-test failed');
  const mapping = parseTickerExchange({fields: ['cik', 'name', 'ticker', 'exchange'], data: [[123, 'Example Inc.', 'EXMP', 'Nasdaq']]});
  const listed = attachListedIssuer(parsed, mapping);
  if (listed.length !== parsed.length || listed.some(item => item.ticker !== null)) throw new Error('unmatched issuer preservation self-test failed');
  const mapped = attachListedIssuer([{...parsed[0], cik: '0000000123'}], mapping);
  if (mapped.length !== 1 || mapped[0].ticker !== 'EXMP' || mapped[0].exchange !== 'Nasdaq') throw new Error('ticker/exchange enrichment self-test failed');
  const ai = analyzeText('The company plans to launch an artificial intelligence data center business for customers.');
  if (!ai.length) throw new Error('AI phrase screen self-test failed');
  if (analyzeText('Risk Factors: our artificial intelligence product may not succeed.').length) throw new Error('risk-section suppression self-test failed');
  if (analyzeText('Americas Gold and Silver Corp., a producer of silver and other critical minerals supporting artificial intelligence, is increasing production.').length) throw new Error('commodity demand mention should not create an AI operating lead');
  if (!analyzeText('The company is launching an AI data center business and will provide compute capacity to customers.').length) throw new Error('issuer AI operating business language should remain eligible');
  if (expectedIndexSkipReason('2026-10-10', '2026-10-14') !== 'weekend' || expectedIndexSkipReason('2026-10-12', '2026-10-14') !== 'SEC federal holiday' || expectedIndexSkipReason('2026-10-14', '2026-10-14')?.startsWith('current ET date') !== true) throw new Error('SEC index expected-skip calendar self-test failed');
  if (expectedIndexSkipReason('2026-10-13', '2026-10-14') !== null) throw new Error('prior SEC business day should be checked');
  const longRisk = `Item 1A. Risk Factors. ${'Disclosure text without AI terms. '.repeat(80)} Our artificial intelligence data center business will serve customers.`;
  if (analyzeText(longRisk).length) throw new Error('long risk-section suppression self-test failed');
  const afterRisk = `${longRisk} Item 2. Properties. We launched an artificial intelligence data center for customers.`;
  if (!analyzeText(afterRisk).length) throw new Error('risk-section boundary self-test failed');
  const docs = relevantDocuments('<DOCUMENT><TYPE>8-K\n<TEXT><p>Item 5.03</p></TEXT></DOCUMENT><DOCUMENT><TYPE>EX-99.1\n<TEXT><p>AI business</p></TEXT></DOCUMENT><DOCUMENT><TYPE>EX-3.1\n<TEXT>The Company changed its corporate name from Beta Manufacturing Inc. to Current AI Systems Inc.</TEXT></DOCUMENT><DOCUMENT><TYPE>EX-101.SCH\n<TEXT>AI taxonomy</TEXT></DOCUMENT>', '8-K');
  if (docs.length !== 3 || docs[1].type !== 'EX-99.1' || docs[2].type !== 'EX-3.1') throw new Error('relevant document extraction self-test failed');
  const filingNameEvidence = docs.filter(doc => doc.type === '8-K' || isLegalNameExhibit(doc)).map(doc => doc.text).join(' ');
  if (!isNameChangeLead(filingNameEvidence, '8-K')) throw new Error('legal name exhibit corroboration self-test failed');
  if (aiDeltaLabel(ai, []) !== 'AI operating disclosure first detected versus prior same-form filing') throw new Error('AI delta self-test failed');
  const priorBusiness = analyzeText('The issuer sells an artificial intelligence customer-support product for banks. AI-powered translation services are also sold to travelers.');
  const currentBusiness = analyzeText('The issuer sells an artificial intelligence customer-support product for banks. AI-powered GPU data center capacity leasing for cloud customers will begin this year.');
  if (priorBusiness.length !== currentBusiness.length) throw new Error('new-language fixture must keep keyword counts steady');
  if (!novelAiEvidence(currentBusiness, priorBusiness).length || !aiDeltaLabel(currentBusiness, priorBusiness).startsWith('New AI operating-disclosure wording')) throw new Error('new AI operating-disclosure phrase self-test failed');
  const nearDuplicate = analyzeText('The issuer expects AI-powered data center services for regional cloud customers to expand.');
  const similarPrior = analyzeText('The issuer expects AI-powered data center services for regional cloud clients to expand.');
  if (novelAiEvidence(nearDuplicate, similarPrior).length) throw new Error('near-duplicate AI wording false-positive self-test failed');
  return true;
}

async function indexFallbackSelfTest() {
  const header = 'CIK|Company Name|Form Type|Date Filed|Filename\n';
  const original = '100|Example Corp|8-K|20261207|edgar/data/100/0000000100-26-000123.txt';
  const other = '101|Other Corp|S-1|2026-12-08|edgar/data/101/0000000101-26-000124.txt';
  const cache = new Map();
  let fullCalls = 0;
  const request = async url => {
    if (url.includes('/full-index/')) {
      fullCalls++;
      return {status: 200, body: header + original + '\n' + other};
    }
    return url.endsWith('20261207.idx')
      ? {status: 403, body: '<Error><Code>AccessDenied</Code></Error>'}
      : {status: 404, body: ''};
  };
  const seven = await loadIndexDay('2026-12-07', request, cache);
  const eight = await loadIndexDay('2026-12-08', request, cache);
  if (seven.source !== 'quarterly-master' || seven.rows.length !== 1 || seven.rows[0].filed !== '2026-12-07' ||
      eight.rows.length !== 0 || fullCalls !== 1) throw new Error('SEC quarterly fallback and date filtering self-test failed');
  const daily = await loadIndexDay('2026-12-07', async () => ({status: 200, body: header + original}), new Map());
  if (daily.source !== 'daily-master' || daily.rows.length !== 1) throw new Error('SEC daily index priority self-test failed');
  let missing = false;
  try { await loadIndexDay('2026-12-09', request, cache); }
  catch (error) { missing = /no records for this date/.test(error.message); }
  if (!missing) throw new Error('SEC missing-date guard self-test failed');
  let denied = false;
  try { await loadIndexDay('2026-12-09', async () => ({status: 403, body: 'Request rate threshold exceeded'}), new Map()); }
  catch (error) { denied = /SEC access restriction/.test(error.message); }
  if (!denied) throw new Error('SEC access-restriction guard self-test failed');
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--self-test')) { selfTest(); await indexFallbackSelfTest(); console.log('SEC filing screen self-tests passed'); return; }
  const value = key => { const i = args.indexOf(key); return i >= 0 ? args[i + 1] : null; };
  const lookbackDays = Number(value('--lookback-days') ?? process.env.SEC_LOOKBACK_DAYS ?? 7);
  if (!Number.isInteger(lookbackDays) || lookbackDays < 1 || lookbackDays > 30) throw new Error('lookback-days must be an integer from 1 to 30');
  const feedPath = resolve(value('--feed') ?? 'public/sec-ai-watch.json');
  let feed = { leads: [], checkedAccessions: [] };
  try { feed = JSON.parse(await readFile(feedPath, 'utf8')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const result = await scan({ lookbackDays, feed, userAgent: process.env.SEC_USER_AGENT });
  await writeFile(feedPath, `${JSON.stringify(result, null, 2)}\n`);
  console.log(`SEC scan complete. ${result.leads.length} retained leads; ${result.checkedAccessions.length} checked accessions.`);
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch(error => { console.error(error); process.exitCode = 1; });
