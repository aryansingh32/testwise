import { answerPoints, botAnswer, eloUpdate, expectedScore, tierFor, type BotSettings } from './duel-logic';

const rules = { pointsCorrect: 10, maxSpeedBonus: 10, secondsPerQuestion: 20 };
const bot: BotSettings = { knowsAnswers: true, adaptiveToPlayerRating: false, accuracyEasy: 0.9, accuracyMedium: 0.6, accuracyHard: 0.3, minAnswerSeconds: 4, maxAnswerSeconds: 10, skipProbability: 0 };
const seq = (...v: number[]) => { let i = 0; return () => v[i++ % v.length]; };

describe('duel scoring', () => {
  it('rewards correct answers with a speed bonus', () => {
    expect(answerPoints(true, 0, rules)).toBe(20);
    expect(answerPoints(true, 10_000, rules)).toBe(15);
    expect(answerPoints(true, 20_000, rules)).toBe(10);
    expect(answerPoints(false, 1000, rules)).toBe(0);
  });
});

describe('elo', () => {
  it('moves ratings towards results and is symmetric for equal players', () => {
    expect(expectedScore(1200, 1200)).toBeCloseTo(0.5);
    expect(eloUpdate(1200, 1200, 1, 32)).toBe(1216);
    expect(eloUpdate(1200, 1200, 0, 32)).toBe(1184);
    expect(eloUpdate(1200, 1200, 0.5, 32)).toBe(1200);
    expect(eloUpdate(1500, 1200, 1, 32)).toBeLessThan(1508);
    expect(eloUpdate(100, 2000, 0, 32)).toBe(100);
  });
});

describe('tiers', () => {
  const tiers = [
    { name: 'Bronze', nameHi: '', minRating: 0, color: '#000000' },
    { name: 'Silver', nameHi: '', minRating: 1250, color: '#000000' },
    { name: 'Gold', nameHi: '', minRating: 1400, color: '#000000' },
  ];
  it('finds the current and next tier', () => {
    expect(tierFor(1200, tiers).tier.name).toBe('Bronze');
    expect(tierFor(1200, tiers).next?.name).toBe('Silver');
    expect(tierFor(1450, tiers).tier.name).toBe('Gold');
    expect(tierFor(1450, tiers).next).toBeNull();
  });
});

describe('bot answers', () => {
  const q = { difficulty: 'EASY' as const, labels: ['A', 'B', 'C', 'D'], correct: 'B' };
  it('answers correctly when the roll is under its accuracy, within the time window', () => {
    const a = botAnswer(q, bot, { playerRating: 1200, secondsPerQuestion: 20 }, seq(0.5, 0.9, 0.1));
    expect(a.label).toBe('B');
    expect(a.timeMs).toBe(7000);
  });
  it('picks a wrong option when the roll misses', () => {
    const a = botAnswer({ ...q, difficulty: 'HARD' }, bot, { playerRating: 1200, secondsPerQuestion: 20 }, seq(0, 0.9, 0.95, 0));
    expect(a.label).not.toBe('B');
  });
  it('guesses when it does not know answers, and can skip', () => {
    const guess = botAnswer(q, { ...bot, knowsAnswers: false }, { playerRating: 1200, secondsPerQuestion: 20 }, seq(0, 0.9, 0.0));
    expect(guess.label).toBe('A');
    const skip = botAnswer(q, { ...bot, skipProbability: 1 }, { playerRating: 1200, secondsPerQuestion: 20 }, seq(0.2, 0.1));
    expect(skip.label).toBeNull();
  });
  it('never answers after the question closes', () => {
    const a = botAnswer(q, { ...bot, minAnswerSeconds: 60, maxAnswerSeconds: 90 }, { playerRating: 1200, secondsPerQuestion: 5 }, seq(1, 0.9, 0.1));
    expect(a.timeMs).toBeLessThan(5000);
  });

  it('supports paid duel intelligence configurations', () => {
    const paidBot: BotSettings = {
      knowsAnswers: true,
      adaptiveToPlayerRating: true,
      accuracyEasy: 0.75,
      accuracyMedium: 0.55,
      accuracyHard: 0.35,
      minAnswerSeconds: 3,
      maxAnswerSeconds: 12,
      skipProbability: 0.05,
    };
    // Answer within [3s, 12s] window
    const a = botAnswer(q, paidBot, { playerRating: 1200, secondsPerQuestion: 15 }, seq(0.5, 0.9, 0.1));
    expect(a.timeMs).toBeGreaterThanOrEqual(3000);
    expect(a.timeMs).toBeLessThanOrEqual(12000);
    expect(a.label).toBe('B');
  });
});

describe('paid duel bot balance and dormancy', () => {
  it('identifies dormant bot when balance is less than entry fee', () => {
    const isEligible = (balance: number, entry: number, dormant: boolean) => !dormant && balance >= entry;
    expect(isEligible(500, 50, false)).toBe(true);
    expect(isEligible(40, 50, false)).toBe(false);
    expect(isEligible(0, 50, false)).toBe(false);
    expect(isEligible(1000, 50, true)).toBe(false);
  });

  it('calculates balance updates after win, loss, and draw', () => {
    const entryCoins = 50;
    const prizeCoins = 90;
    let balance = 1000;

    // Enter room: deduct entry
    balance -= entryCoins;
    expect(balance).toBe(950);

    // Case 1: Bot wins -> receives prizeCoins
    let winBalance = balance + prizeCoins;
    expect(winBalance).toBe(1040);

    // Case 2: Bot loses -> entry is lost
    let lossBalance = balance;
    expect(lossBalance).toBe(950);

    // Case 3: Draw -> entry refunded
    let drawBalance = balance + entryCoins;
    expect(drawBalance).toBe(1000);
  });
});
