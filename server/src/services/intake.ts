export type IntakeType = "MATERIAL" | "SERVICE" | "TRAVEL" | "MISC";

export interface IntakeResult {
  type: IntakeType;
  title: string;
  description: string;
  department: string;
  amount: number | null;
  currency: string | null;
  quantity: number | null;
  deadline: string | null;
  travel: { origin: string | null; destination: string | null; domestic: boolean | null };
  confidence: number;
  matched: string[];
}

export interface IntakeService {
  parse(description: string): Promise<IntakeResult>;
}

const DEPARTMENT_KEYWORDS: Array<[RegExp, string]> = [
  [/\b(engineering|dev(team)?|software team|it team|tech)\b/i, "Engineering"],
  [/\b(marketing|brand|growth)\b/i, "Marketing"],
  [/\b(sales|business development|bizdev)\b/i, "Sales"],
  [/\b(hr|human resources|people team)\b/i, "HR"],
  [/\b(finance|accounts|accounting)\b/i, "Finance"],
  [/\b(operations|ops|facilities|admin team)\b/i, "Operations"],
  [/\b(design|creative|ux)\b/i, "Design"],
];

const TYPE_KEYWORDS: Array<[RegExp, IntakeType]> = [
  [/\b(laptops?|desktops?|monitors?|keyboards?|mice?|mouses?|hardware|servers?|equipment|materials?|supplies|devices?|phones?|headsets?)\b/i, "MATERIAL"],
  [/\b(software|licen[cs]es?|subscriptions?|saas|trainings?|courses?|consulting|consultants?|services?|maintenance|support contracts?|agenc(?:y|ies))\b/i, "SERVICE"],
  [/\b(flights?|hotels?|trips?|travel|conferences?|offsites?|visits?|tickets?|reimburse)\b/i, "TRAVEL"],
];

const MONTHS =
  "january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|oct|nov|dec";

const MONTH_INDEX: Record<string, number | undefined> = {
  january: 0, february: 1, march: 2, april: 3, may: 4, june: 5, july: 6,
  august: 7, september: 8, october: 9, november: 10, december: 11,
  jan: 0, feb: 1, mar: 2, apr: 3, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

const DEADLINE_RE = new RegExp(
  String.raw`\b(?:by|before|until|on)\s+(?:(${MONTHS})\.?\s+(\d{1,2})(?!\d)(?:st|nd|rd|th)?(?:\s*,?\s*(\d{4}))?|(\d{1,2})(?!\d)(?:st|nd|rd|th)?\s+(${MONTHS})\.?(?:\s*,?\s*(\d{4}))?|(${MONTHS})\.?(?:\s*,?\s*(\d{4}))?)`,
  "i",
);

function codeToCurrency(token: string): string {
  const t = token.toLowerCase();
  if (t === "₹" || t.startsWith("rs") || t === "inr") return "INR";
  if (t === "$" || t === "usd") return "USD";
  if (t === "€" || t === "eur") return "EUR";
  if (t === "£" || t === "gbp") return "GBP";
  if (t === "¥" || t === "jpy") return "JPY";
  if (t === "aed") return "AED";
  if (t === "sgd") return "SGD";
  if (t === "aud") return "AUD";
  if (t === "cad") return "CAD";
  return "INR";
}

const CUR_TOKEN = String.raw`(₹|\$|€|£|¥|\bRs\.?|\bINR|\bUSD|\bEUR|\bGBP|\bJPY|\bAED|\bSGD|\bAUD|\bCAD)`;

function parseAmountAndCurrency(text: string): { amount: number | null; currency: string | null; matched: string[] } {
  const matched: string[] = [];
  let amount: number | null = null;
  let currency: string | null = null;

  const lakh = text.match(new RegExp(String.raw`(?:₹|\bRs\.?|\bINR)\s*([\d,]+(?:\.\d+)?)\s*(?:lakh|lakhs|l)\b`, "i"));
  if (lakh) {
    amount = parseFloat(lakh[1].replace(/,/g, "")) * 100000;
    currency = "INR";
    matched.push(lakh[0]);
    return { amount, currency, matched };
  }

  const crore = text.match(new RegExp(String.raw`(?:₹|\bRs\.?|\bINR)\s*([\d,]+(?:\.\d+)?)\s*(?:crore|cr)\b`, "i"));
  if (crore) {
    amount = parseFloat(crore[1].replace(/,/g, "")) * 10000000;
    currency = "INR";
    matched.push(crore[0]);
    return { amount, currency, matched };
  }

  const leading = text.match(new RegExp(String.raw`${CUR_TOKEN}\s*([\d,]+(?:\.\d+)?)`, "i"));
  if (leading) {
    currency = codeToCurrency(leading[1]);
    amount = parseFloat(leading[2].replace(/,/g, ""));
    matched.push(leading[0]);
    return { amount, currency, matched };
  }

  const trailing = text.match(new RegExp(String.raw`([\d,]+(?:\.\d+)?)\s*${CUR_TOKEN}\b`, "i"));
  if (trailing) {
    amount = parseFloat(trailing[1].replace(/,/g, ""));
    currency = codeToCurrency(trailing[2]);
    matched.push(trailing[0]);
    return { amount, currency, matched };
  }

  const shorthand = text.match(/([\d,]+(?:\.\d+)?)\s*(?:k|thousand)\b/i);
  if (shorthand) {
    amount = parseFloat(shorthand[1].replace(/,/g, "")) * 1000;
    currency = "INR";
    matched.push(shorthand[0]);
    return { amount, currency, matched };
  }

  const bare = text.match(/(?:budget|cost|around|about|approx\.?|~|of|for)?\s*([\d,]+(?:\.\d+)?)\s*(?=[a-z]|$|,|\.)/i);
  if (bare && bare[1] && bare[1].length >= 3) {
    amount = parseFloat(bare[1].replace(/,/g, ""));
    currency = "INR";
    matched.push(bare[0].trim());
  }

  return { amount, currency, matched };
}

function parseDeadline(text: string): { iso: string; raw: string } | null {
  const m = text.match(DEADLINE_RE);
  if (!m) return null;
  const monthName = (m[1] || m[5] || m[7] || "").toLowerCase();
  const monthIndex = MONTH_INDEX[monthName];
  const dayToken = m[2] ?? m[4];
  const day = dayToken ? parseInt(dayToken, 10) : 1;
  if (monthIndex === undefined || day < 1 || day > 31) return null;
  const yearToken = m[3] ?? m[6] ?? m[8];
  let year: number;
  if (yearToken) {
    year = parseInt(yearToken, 10);
  } else {
    const now = new Date();
    year = now.getFullYear();
    const todayMid = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (new Date(year, monthIndex, day).getTime() < todayMid.getTime()) year += 1;
  }
  const mm = String(monthIndex + 1).padStart(2, "0");
  const dd = String(day).padStart(2, "0");
  return { iso: `${year}-${mm}-${dd}`, raw: m[0].trim() };
}

function parseQuantity(text: string): number | null {
  const m = text.match(/\b(\d+)\s+(?:units?|pcs?|pieces?|seats?|licenses?|licences?|tickets?|laptops?|desktops?|monitors?|headsets?|licenses?|mice?|mouses?)\b/i);
  return m ? parseInt(m[1], 10) : null;
}

function parseTravel(text: string): { origin: string | null; destination: string | null; domestic: boolean | null } {
  const fromTo = text.match(/\bfrom\s+([A-Za-z ]+?)\s+to\s+([A-Za-z ]+?)(?=[,.;]|\bby\b|\bon\b|$)/i);
  let domestic: boolean | null = null;
  if (/\b(international|abroad|overseas|foreign)\b/i.test(text)) domestic = false;
  else if (/\b(domestic|local)\b/i.test(text)) domestic = true;
  return {
    origin: fromTo ? fromTo[1].trim() : null,
    destination: fromTo ? fromTo[2].trim() : null,
    domestic,
  };
}

export class MockIntakeService implements IntakeService {
  async parse(description: string): Promise<IntakeResult> {
    const matched: string[] = [];
    let type: IntakeType = "MISC";
    for (const [re, t] of TYPE_KEYWORDS) {
      const m = description.match(re);
      if (m) {
        type = t;
        matched.push(m[0]);
        break;
      }
    }

    let department = "General";
    for (const [re, dept] of DEPARTMENT_KEYWORDS) {
      const m = description.match(re);
      if (m) {
        department = dept;
        matched.push(m[0]);
        break;
      }
    }

    const { amount, currency, matched: amountMatches } = parseAmountAndCurrency(description);
    matched.push(...amountMatches);
    const quantity = parseQuantity(description);
    if (quantity !== null) matched.push(`${quantity} units`);
    const deadlineMatch = parseDeadline(description);
    const deadline = deadlineMatch ? deadlineMatch.iso : null;
    if (deadlineMatch) matched.push(deadlineMatch.raw);
    const travel = parseTravel(description);

    const firstSentence = description.split(/[.!?\n]/)[0].trim();
    const title = (firstSentence.length > 0 ? firstSentence : description).slice(0, 80);

    let confidence = 0.3;
    if (type !== "MISC") confidence += 0.2;
    if (amount !== null) confidence += 0.2;
    if (department !== "General") confidence += 0.15;
    if (quantity !== null || deadline) confidence += 0.15;

    return {
      type,
      title,
      description,
      department,
      amount,
      currency,
      quantity,
      deadline,
      travel,
      confidence: Math.min(confidence, 0.98),
      matched,
    };
  }
}

export const intakeService: IntakeService = new MockIntakeService();