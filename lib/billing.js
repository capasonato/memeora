'use strict';
// Billing, plans and partner commission.
//
// Three things live here and nothing else does:
//   1. what each plan contains and which feature each part of the app needs
//   2. how a partner's commission is worked out
//   3. which payment provider is configured (the adapters themselves are thin)
//
// Money is always in integer cents. Nothing in this file ever guesses a price from a string.

const PLANS = [
  {
    id: 'guestbook', name: 'Guestbook', priceCents: 4900,
    blurb: 'Voice messages, all themes, offline recording, 12 months, ZIP download.',
  },
  {
    id: 'questions', name: 'Guestbook + Questions', priceCents: 6900, badge: 'Best value',
    blurb: 'Adds question guestbook, transcripts, photos and the printable host kit.',
  },
  {
    id: 'everything', name: 'Everything', priceCents: 9900,
    blurb: 'Adds the dial-in phone line, voice thank-you, highlight reels and family links.',
  },
];

const PLAN_IDS = PLANS.map((p) => p.id);
const RANK = { guestbook: 1, questions: 2, everything: 3 };

// Every gated capability names the plan it belongs to. Anything not listed is available to all.
const FEATURES = {
  voice: 'guestbook',
  themes: 'guestbook',
  zip: 'guestbook',
  questions: 'questions',
  transcripts: 'questions',
  photos: 'questions',
  hostkit: 'questions',
  dialin: 'everything',
  thanks: 'everything',
  collections: 'everything',
};

const plan = (id) => PLANS.find((p) => p.id === id) || null;
const planOf = (event) => (PLAN_IDS.includes(event && event.plan) ? event.plan : 'guestbook');

// A paid event gets everything its plan names. An unpaid or refunded one keeps nothing gated
// open, which is why this is checked on the server for every request, not just in the UI.
function allows(event, feature) {
  const need = FEATURES[feature];
  if (!need) return true;
  if (!event) return false;
  if (event.plan_status !== 'paid') return false;
  return (RANK[planOf(event)] || 0) >= (RANK[need] || 0);
}

function lockedFeatures(event) {
  const out = {};
  for (const [feature, need] of Object.entries(FEATURES)) out[feature] = !allows(event, feature);
  return out;
}

// ---------- partner commission ----------
// 20% standard, 25% for a partner who has brought in enough paid events. The rate is stored on
// the partner so a hand-negotiated deal is possible, and the volume rate is applied from the
// next payment after the threshold is crossed.
const COMMISSION_STANDARD_BPS = 2000;
const COMMISSION_VOLUME_BPS = 2500;
const VOLUME_THRESHOLD = 10;

const commissionCents = (amountCents, bps) => Math.max(0, Math.round((Number(amountCents) || 0) * (Number(bps) || 0) / 10000));

function bpsFor(partner, paidSalesBefore) {
  const stored = Number(partner && partner.commission_bps);
  const base = Number.isFinite(stored) && stored > 0 ? stored : COMMISSION_STANDARD_BPS;
  if ((paidSalesBefore || 0) >= VOLUME_THRESHOLD) return Math.max(base, COMMISSION_VOLUME_BPS);
  return base;
}

// ---------- provider configuration ----------
const env = (name, fallback) => {
  const v = process.env['MEMORA_' + name] !== undefined ? process.env['MEMORA_' + name] : process.env['EK_' + name];
  return v === undefined || v === '' ? fallback : v;
};

// off    nothing is charged and every event is created as paid (development, and the state
//        before the payment account exists)
// manual the host is shown payment instructions and the owner marks the payment as received
// paddle / stripe  a hosted checkout; requires the keys below
function config() {
  const mode = String(env('BILLING_MODE', 'off')).toLowerCase();
  const provider = String(env('PAYMENTS_PROVIDER', mode === 'off' ? 'none' : 'manual')).toLowerCase();
  return {
    mode,
    provider,
    live: mode !== 'off',
    configured: mode !== 'off' && (provider === 'manual' || Boolean(env(provider.toUpperCase() + '_KEY', ''))),
    currency: String(env('CURRENCY', 'EUR')).toUpperCase(),
    seller: String(env('SELLER_NAME', 'Memora')),
    bank: {
      holder: String(env('BANK_HOLDER', '')),
      iban: String(env('BANK_IBAN', '')),
      bic: String(env('BANK_BIC', '')),
      note: String(env('BANK_NOTE', '')),
    },
  };
}

const money = (cents, currency = 'EUR') => {
  const symbol = currency === 'EUR' ? '€' : currency === 'USD' ? '$' : currency === 'GBP' ? '£' : '';
  const whole = Math.floor(Math.abs(cents) / 100);
  const rest = String(Math.abs(cents) % 100).padStart(2, '0');
  return (cents < 0 ? '-' : '') + symbol + whole + (rest === '00' ? '' : '.' + rest);
};

module.exports = {
  PLANS, PLAN_IDS, FEATURES, plan, planOf, allows, lockedFeatures, money,
  COMMISSION_STANDARD_BPS, COMMISSION_VOLUME_BPS, VOLUME_THRESHOLD, commissionCents, bpsFor,
  config,
};
