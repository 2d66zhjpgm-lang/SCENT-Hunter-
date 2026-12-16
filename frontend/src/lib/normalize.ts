import type { Offer } from '../types';

/** Fill in defaults so a partial offer (old snapshot, unexpected store data) can never crash the screen. */
export function normalizeOffer(o: Offer): Offer {
  const unknown = { status: 'unknown' as const, amount_eur: null, note: '' };
  return {
    ...o,
    flags: o.flags ?? [],
    shipping: o.shipping ?? unknown,
    taxes: o.taxes ?? unknown,
    match: o.match ?? { size: 'unknown', concentration: 'unknown', score: 50 },
    trust: o.trust ?? { score: 50, level: 'medium', signals: [], disclaimer: 'Reliability not scored yet.' },
  };
}

