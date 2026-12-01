ALTER TABLE "User" ADD COLUMN "targetYear" INTEGER, ADD COLUMN "dailyGoalQuestions" INTEGER NOT NULL DEFAULT 25;
ALTER TABLE "User" ADD CONSTRAINT "User_dailyGoalQuestions_check" CHECK ("dailyGoalQuestions" BETWEEN 5 AND 100);
