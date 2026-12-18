import { createHash } from 'node:crypto';
import { paidDuelTeamRulesSchema } from '@testwise/shared';

const names = ['Comets', 'Falcons', 'Sparks', 'Orbits', 'Fireflies', 'Kestrels', 'Novas', 'Meteors'];
const colors = ['#93C5FD', '#FCD34D', '#6EE7B7', '#FDA4AF', '#C4B5FD', '#67E8F9'];

export function teamRules(value: unknown) {
  const parsed = paidDuelTeamRulesSchema.safeParse(value ?? {});
  return parsed.success ? parsed.data : paidDuelTeamRulesSchema.parse({});
}

export function roomTeams(roomId: string, value: unknown) {
  const rules = teamRules(value);
  const hash = createHash('sha256').update(roomId).digest();
  const choose = (values: string[], roll: number, excluded?: string | null) => {
    const options = values.filter((value) => value.toLowerCase() !== excluded?.toLowerCase());
    return options[roll % options.length];
  };
  const aName = rules.teamAName ?? choose(names, hash[0], rules.teamBName);
  const bName = rules.teamBName ?? choose(names, hash[1], aName);
  const aColor = rules.teamAColor ?? choose(colors, hash[2], rules.teamBColor);
  const bColor = rules.teamBColor ?? choose(colors, hash[3], aColor);
  return { A: { name: aName, color: aColor }, B: { name: bName, color: bColor } };
}

export function minimumTeamHumans(size: number, scheduled: boolean, value: unknown) {
  return Math.max(1, size - (scheduled && size > 1 ? teamRules(value).allowedVacancies : 0));
}

export function teamPrize(advertised: number, entry: number, humans: number, winners: number) {
  return winners > 0 ? Math.floor(Math.min(advertised, entry * humans) / winners) * winners : 0;
}
