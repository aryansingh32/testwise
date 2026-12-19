-- Fix legacy 1v1 check constraints so 2v2, 3v3, and 4v4 winning-team prize pools up to entryCoins * teamSize * 2 are valid in PostgreSQL.

ALTER TABLE "DuelOffer" DROP CONSTRAINT IF EXISTS "duel_offer_prize_within_pool";
ALTER TABLE "DuelOffer" ADD CONSTRAINT "duel_offer_prize_within_pool"
  CHECK ("entryCoins" > 0 AND "prizeCoins" >= 0 AND "prizeCoins" <= ("entryCoins" * "teamSize" * 2));

ALTER TABLE "DuelRoom" DROP CONSTRAINT IF EXISTS "duel_room_prize_within_pool";
ALTER TABLE "DuelRoom" ADD CONSTRAINT "duel_room_prize_within_pool"
  CHECK ("prizeCoins" >= 0 AND "prizeCoins" <= ("entryCoins" * "teamSize" * 2));
