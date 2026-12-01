/** Seeded restock-policy simulation. Rates are caller assumptions, not store measurements. */

export const DEFAULT_ASSUMPTIONS = Object.freeze({
  seed: 20261204,
  trials: 4000,
  pWrongTote: 0.08,
  pLookalike: 0.06,
  pPartialLift: 0.07,
  pHardwareDrop: 0.04,
  pMisplacedBay: 0.1,
  pShelfMiss: 0.02,
  pShelfFalsePass: 0.05,
});

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(n, lo, hi) {
  const x = Number(n);
  if (!Number.isFinite(x)) return lo;
  return Math.min(hi, Math.max(lo, x));
}

function rate(n) {
  return clamp(n, 0, 1);
}

export function normalizeAssumptions(input = {}) {
  const src = { ...DEFAULT_ASSUMPTIONS, ...input };
  return {
    seed: clamp(src.seed, 0, 0xffffffff) >>> 0,
    trials: Math.round(clamp(src.trials, 200, 20000)),
    pWrongTote: rate(src.pWrongTote),
    pLookalike: rate(src.pLookalike),
    pPartialLift: rate(src.pPartialLift),
    pHardwareDrop: rate(src.pHardwareDrop),
    pMisplacedBay: rate(src.pMisplacedBay),
    pShelfMiss: rate(src.pShelfMiss),
    pShelfFalsePass: rate(src.pShelfFalsePass),
  };
}

/**
 * Scan-only closes on every attempt, including a wrong tote, a lookalike, a short lift,
 * a missing scale reading, or the wrong bay.
 * Three-check closes only when identity and lift passed, and the shelf check agrees.
 * A wrong bay can still slip through with probability pShelfFalsePass.
 * A correct shelf can be rejected with probability pShelfMiss (a false open, not a false close).
 */
export function runComparison(input = {}) {
  const assumptions = normalizeAssumptions(input);
  const rand = mulberry32(assumptions.seed);
  const scan = { closed: 0, falseClosed: 0 };
  const three = { closed: 0, falseClosed: 0, falseOpen: 0 };
  let correct = 0;
  const examples = [];

  for (let i = 0; i < assumptions.trials; i++) {
    const fault = {
      wrongTote: rand() < assumptions.pWrongTote,
      lookalike: rand() < assumptions.pLookalike,
      partialLift: rand() < assumptions.pPartialLift,
      hardwareDrop: rand() < assumptions.pHardwareDrop,
      misplacedBay: rand() < assumptions.pMisplacedBay,
    };
    const anyFault = Object.values(fault).some(Boolean);
    if (!anyFault) correct += 1;

    const scanClosed = true;
    scan.closed += 1;
    if (anyFault) scan.falseClosed += 1;

    const identityOk = !fault.wrongTote && !fault.lookalike;
    const liftOk = !fault.partialLift && !fault.hardwareDrop;
    const bayOk = !fault.misplacedBay;
    let threeClosed = false;
    if (identityOk && liftOk && bayOk) {
      threeClosed = rand() >= assumptions.pShelfMiss;
    } else if (identityOk && liftOk && !bayOk) {
      threeClosed = rand() < assumptions.pShelfFalsePass;
    }
    if (threeClosed) three.closed += 1;
    if (threeClosed && anyFault) three.falseClosed += 1;
    if (!threeClosed && !anyFault) three.falseOpen += 1;

    if (examples.length < 6 && (anyFault || i < 2)) {
      examples.push({
        trial: i + 1,
        fault,
        correct: !anyFault,
        scanClosed,
        threeClosed,
      });
    }
  }

  const trials = assumptions.trials;
  return {
    label: "SIMULATED",
    assumptions,
    trials,
    seed: assumptions.seed,
    correct,
    scanOnly: {
      ...scan,
      falseCloseRate: scan.falseClosed / trials,
    },
    threeCheck: {
      ...three,
      falseCloseRate: three.falseClosed / trials,
      falseOpenRate: three.falseOpen / trials,
    },
    examples,
  };
}
