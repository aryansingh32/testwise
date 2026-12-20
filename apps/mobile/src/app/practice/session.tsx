import { Ionicons } from '@expo/vector-icons';
import {
  type ContentBlock,
  type PracticeAnswerResultDto,
  type PracticeSessionDto,
  type PracticeSessionQuestionDto,
} from '@testwise/shared';
import { useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { Header } from '../../components/Header';
import { ProgressBar } from '../../components/home/ProgressBar';
import { OptionContentRenderer, QuestionContentRenderer, RichBlocksList } from '../../components/QuestionContentRenderer';
import { AppText, Button, ErrorState, Loading, MIN_TOUCH_TARGET, Screen } from '../../components/ui';
import { api } from '../../lib/api';
import { useLocalized } from '../../lib/format';
import { formatMath } from '../../lib/math';
import { useSession } from '../../lib/session';
import { PetAnchor } from '../../pet/anchors';
import { PetHelpButton, usePetPage } from '../../pet/PetProvider';
import { usePetScrollContainer } from '../../pet/scroll';
import { light, palette, radius } from '../../theme/tokens';

export default function PracticeSessionScreen() {
  const { t } = useTranslation();
  const L = useLocalized();
  const { user, refreshUser } = useSession();
  const qc = useQueryClient();
  const params = useLocalSearchParams<{
    sessionId?: string;
    mode?: string;
    examId?: string;
    subjectId?: string;
    chapterId?: string;
    topicId?: string;
    difficulty?: string;
    count?: string;
    title?: string;
  }>();

  const { bindScrollRef, onPetScroll } = usePetScrollContainer('practice-session', 0);
  usePetPage({
    route: '/practice/session',
    pageKey: 'practice_session',
    scrollKey: 'practice-session',
  });

  const [session, setSession] = useState<PracticeSessionDto | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [idx, setIdx] = useState(0);
  const [selectedLabels, setSelectedLabels] = useState<string[]>([]);
  const [numericDraft, setNumericDraft] = useState('');
  const [answerResult, setAnswerResult] = useState<PracticeAnswerResultDto | null>(null);
  const [hintText, setHintText] = useState<string | null>(null);
  const [hintBlocks, setHintBlocks] = useState<ContentBlock[] | null>(null);
  const [hintLevel, setHintLevel] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [completionError, setCompletionError] = useState<unknown>(null);
  const [xpEarned, setXpEarned] = useState(0);
  const qStartRef = useRef(0);
  const initOnceRef = useRef(false);

  const loadOrCreate = async () => {
    setLoading(true);
    setError(null);
    try {
      let s: PracticeSessionDto;
      if (params.sessionId) {
        s = await api<PracticeSessionDto>(`/v1/practice/sessions/${encodeURIComponent(params.sessionId)}`);
      } else {
        const mode = (['PRACTICE', 'LEARN', 'MISTAKE', 'PYQ', 'REVISION', 'SPEED', 'ADAPTIVE'].includes(
          String(params.mode ?? ''),
        )
          ? params.mode
          : 'PRACTICE') as 'PRACTICE' | 'LEARN' | 'MISTAKE' | 'PYQ' | 'REVISION' | 'SPEED' | 'ADAPTIVE';

        s = await api<PracticeSessionDto>('/v1/practice/sessions', {
          method: 'POST',
          body: {
            mode,
            titleEn: params.title ? `Practise: ${params.title}` : undefined,
            examId: params.examId || undefined,
            subjectId: params.subjectId || undefined,
            chapterId: params.chapterId || undefined,
            topicId: params.topicId || undefined,
            difficulty:
              params.difficulty === 'EASY' || params.difficulty === 'MEDIUM' || params.difficulty === 'HARD'
                ? params.difficulty
                : undefined,
            count: Math.min(30, Math.max(5, Number(params.count) || 10)),
          },
        });
      }
      setSession(s);
      if (typeof s.xpEarned === 'number' && s.xpEarned > 0) {
        setXpEarned(s.xpEarned);
      }
      setCompleted(s.status === 'COMPLETED');
      qStartRef.current = Date.now();
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initOnceRef.current) return;
    initOnceRef.current = true;
    void loadOrCreate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const questions: PracticeSessionQuestionDto[] = session?.questions ?? [];
  const currentQ = questions[idx];

  const handleSubmit = async (skipped = false) => {
    if (!session || !currentQ || submitting) return;
    setSubmitting(true);
    try {
      const elapsedSec = Math.max(1, Math.round((Date.now() - qStartRef.current) / 1000));
      const numVal =
        !skipped && currentQ.type === 'NUMERIC' && numericDraft.trim() !== '' && Number.isFinite(Number(numericDraft))
          ? Number(numericDraft)
          : undefined;
      const res = await api<PracticeAnswerResultDto>(`/v1/practice/sessions/${session.id}/answer`, {
        method: 'POST',
        body: {
          questionId: currentQ.id,
          selectedLabels: skipped ? [] : selectedLabels,
          numericValue: numVal,
          skipped,
          hintsUsed: hintText ? 1 : 0,
          timeSpentSec: elapsedSec,
        },
      });
      setAnswerResult(res);
    } catch (e) {
      setError(e);
    } finally {
      setSubmitting(false);
    }
  };

  const handleHint = async () => {
    if (!session || !currentQ) return;
    const nextLevel = Math.min(3, Math.max(1, hintLevel + 1));
    try {
      const res = await api<{
        hintText?: string;
        blocks?: ContentBlock[] | null;
        hint?: string;
        hintEn?: string;
        text?: string;
        level?: number;
      }>(`/v1/practice/sessions/${session.id}/hint`, {
        method: 'POST',
        body: { questionId: currentQ.id, level: nextLevel },
      });
      setHintLevel(res.level ?? nextLevel);
      setHintText(
        res.hintText ??
          res.hint ??
          res.hintEn ??
          res.text ??
          'Check the core formula or eliminate wrong choices first.',
      );
      setHintBlocks(res.blocks?.length ? res.blocks : null);
    } catch {
      setHintLevel(nextLevel);
      setHintText('Identify the core concept tested in this stem before computing.');
      setHintBlocks(null);
    }
  };

  const handleNext = async () => {
    if (!session) return;
    if (idx + 1 < questions.length) {
      setIdx((i) => i + 1);
      setSelectedLabels([]);
      setNumericDraft('');
      setAnswerResult(null);
      setHintText(null);
      setHintBlocks(null);
      setHintLevel(0);
      qStartRef.current = Date.now();
    } else {
      setCompletionError(null);
      setSubmitting(true);
      try {
        const done = await api<{ session: PracticeSessionDto; xpEarned: number }>(`/v1/practice/sessions/${session.id}/complete`, {
          method: 'POST',
        });
        setSession(done.session);
        setXpEarned(done.xpEarned);
        setCompleted(true);
        void refreshUser();
        void qc.invalidateQueries({
          predicate: ({ queryKey }) =>
            [
              'home',
              'practice-browse',
              'analytics',
              'coin-rewards',
              'pet-context',
              'exam-hub',
              'exam-pyqs',
              'notebook',
            ].includes(String(queryKey[0])),
        });
      } catch (err) {
        setCompletionError(err);
      } finally {
        setSubmitting(false);
      }
    }
  };

  return (
    <Screen theme={light}>
      <Header
        title={session ? L(session.titleEn, session.titleHi) ?? session.titleEn : t('compete.result.practiseTopic')}
        fallback="/practice"
        petAnchorId="practice.question.card"
        right={<PetHelpButton />}
      />

      {loading ? (
        <Loading />
      ) : error && !session ? (
        <ErrorState error={error} onRetry={loadOrCreate} />
      ) : completionError ? (
        <ErrorState error={completionError} onRetry={handleNext} />
      ) : !questions.length ? (
        <View style={styles.center}>
          <Ionicons name="book-outline" size={40} color="#9CA3AF" />
          <AppText weight="extrabold" size={17}>
            {t('practice.noQuestionsTitle')}
          </AppText>
          <AppText size={13} muted style={{ textAlign: 'center' }}>
            {t('practice.noQuestionsBody')}
          </AppText>
          <Button title={t('duels.backToArena')} onPress={() => router.replace('/arena')} />
        </View>
      ) : completed ? (
        (() => {
          const effectiveXpEarned = xpEarned > 0 ? xpEarned : session?.xpEarned ?? 0;
          const answeredToday = session?.answeredToday;
          const dailyGoal = Math.max(1, user?.dailyGoalQuestions ?? 25);
          const todayPct = answeredToday != null ? Math.min(100, Math.round((answeredToday / dailyGoal) * 100)) : 0;
          const goalDone = answeredToday != null && answeredToday >= dailyGoal;
          return (
            <ScrollView contentContainerStyle={styles.body}>
              <View style={styles.summaryCard}>
                <Ionicons name="checkmark-circle" size={44} color={palette.green} />
                <AppText weight="extrabold" size={22}>
                  {t('practice.completeTitle')}
                </AppText>
                {effectiveXpEarned > 0 && (
                  <View style={styles.xpBadge}>
                    <Ionicons name="flash" size={14} color="#92400E" />
                    <AppText weight="extrabold" size={13} color="#92400E">
                      {t('result.xpEarned', { xp: effectiveXpEarned })}
                    </AppText>
                  </View>
                )}
                <AppText numeric weight="extrabold" size={28} color={palette.ink}>
                  {t('practice.accuracyPct', { pct: Math.round(session?.accuracy ?? 0) })}
                </AppText>
                <AppText size={13} muted style={{ textAlign: 'center' }}>
                  {t('practice.statsLine', {
                    correct: session?.correctCount ?? 0,
                    wrong: session?.wrongCount ?? 0,
                    skipped: session?.skippedCount ?? 0,
                    score: Math.round((session?.score ?? 0) * 10) / 10,
                  })}
                </AppText>
                {answeredToday != null && (
                  <View style={styles.todayGoalBox}>
                    <View style={styles.todayGoalHead}>
                      <AppText numeric weight="bold" size={13} color={palette.ink}>
                        {t('practice.todayProgress', { done: answeredToday, goal: dailyGoal })}
                      </AppText>
                      {goalDone && (
                        <AppText weight="bold" size={12} color="#047857">
                          {t('practice.goalReached')}
                        </AppText>
                      )}
                    </View>
                    <ProgressBar
                      progressPct={todayPct}
                      fillColor={goalDone ? palette.green : palette.amber}
                      trackColor="#E5E7EB"
                      height={7}
                    />
                  </View>
                )}
                <View style={{ flexDirection: 'row', gap: 10, alignSelf: 'stretch', marginTop: 8 }}>
                  <Button title={t('duels.backToArena')} onPress={() => router.replace('/arena')} style={{ flex: 1 }} />
                  <Button
                    title={t('practice.practiceHub')}
                    variant="secondary"
                    onPress={() => router.replace('/practice' as never)}
                    style={{ flex: 1 }}
                  />
                </View>
              </View>
            </ScrollView>
          );
        })()
      ) : currentQ ? (
        <ScrollView
          ref={bindScrollRef}
          onScroll={onPetScroll}
          scrollEventThrottle={32}
          contentContainerStyle={styles.body}
        >
          <View style={styles.progressRow}>
            <AppText weight="bold" size={13} muted>
              Question {idx + 1} of {questions.length}
            </AppText>
            {currentQ.topicNameEn && (
              <AppText size={12} muted numberOfLines={1}>
                {currentQ.topicNameEn}
              </AppText>
            )}
          </View>

          <PetAnchor id="practice.question.card" route="/practice/session">
            <View style={styles.qCard}>
              <QuestionContentRenderer
                textEn={currentQ.textEn}
                textHi={currentQ.textHi}
                imageUrl={currentQ.imageUrl}
                contentBlocks={currentQ.contentBlocks}
                passage={currentQ.passage}
                solutionEn={answerResult?.solutionEn ?? currentQ.solutionEn}
                solutionHi={answerResult?.solutionHi ?? currentQ.solutionHi}
                solutionImageUrl={answerResult?.solutionImageUrl ?? currentQ.solutionImageUrl}
                solutionBlocks={answerResult?.solutionBlocks ?? currentQ.solutionBlocks}
                solutionDetails={answerResult?.solutionDetails ?? currentQ.solutionDetails}
                showSolution={Boolean(answerResult)}
                theme={light}
              />

              {(hintText || (hintBlocks && hintBlocks.length > 0)) && (
                <View style={styles.hintBox}>
                  <Ionicons name="bulb-outline" size={16} color={palette.amberDark} style={{ marginTop: 2 }} />
                  <View style={{ flex: 1, gap: 6 }}>
                    {hintText ? (
                      <AppText size={13} style={{ lineHeight: 20 }}>
                        {formatMath(hintText)}
                      </AppText>
                    ) : null}
                    <RichBlocksList blocks={hintBlocks} theme={light} compact />
                  </View>
                </View>
              )}

              {currentQ.type === 'NUMERIC' ? (
                <View style={{ gap: 8 }}>
                  <TextInput
                    value={numericDraft}
                    onChangeText={setNumericDraft}
                    editable={!answerResult}
                    keyboardType="numeric"
                    placeholder={t('compete.result.numericPlaceholder')}
                    style={styles.numericInput}
                  />
                </View>
              ) : (
                <View style={{ gap: 8 }}>
                  {currentQ.options.map((opt) => {
                    const isSelected = selectedLabels.includes(opt.label);
                    const isCorrect = answerResult?.correctLabels?.includes(opt.label);
                    const isWrong = answerResult && isSelected && !isCorrect;
                    const bg = isCorrect
                      ? '#ECFDF5'
                      : isWrong
                        ? '#FEF2F2'
                        : isSelected
                          ? '#EEF2FF'
                          : '#F9FAFB';
                    const border = isCorrect
                      ? palette.green
                      : isWrong
                        ? '#EF4444'
                        : isSelected
                          ? palette.ink
                          : '#E5E7EB';

                    return (
                      <Pressable
                        key={opt.label}
                        disabled={Boolean(answerResult)}
                        onPress={() => {
                          if (currentQ.type === 'MCQ_MULTI') {
                            setSelectedLabels((prev) =>
                              prev.includes(opt.label) ? prev.filter((x) => x !== opt.label) : [...prev, opt.label],
                            );
                          } else {
                            setSelectedLabels([opt.label]);
                          }
                        }}
                        style={[styles.optionBtn, { backgroundColor: bg, borderColor: border }]}
                      >
                        <View style={styles.optLabel}>
                          <AppText weight="extrabold" size={13}>
                            {opt.label}
                          </AppText>
                        </View>
                        <OptionContentRenderer option={opt} theme={light} compact interactiveParent />
                      </Pressable>
                    );
                  })}
                </View>
              )}

              {!answerResult ? (
                <View style={styles.actions}>
                  <Button size="md" variant="secondary" title="Hint" onPress={handleHint} />
                  <Button
                    size="md"
                    variant="secondary"
                    title="Skip"
                    onPress={() => handleSubmit(true)}
                    disabled={submitting}
                  />
                  <Button
                    title="Check answer"
                    onPress={() => handleSubmit(false)}
                    loading={submitting}
                    disabled={
                      currentQ.type === 'NUMERIC' ? numericDraft.trim() === '' : selectedLabels.length === 0
                    }
                    style={{ flex: 1 }}
                  />
                </View>
              ) : (
                <PetAnchor id="practice.question.solution" route="/practice/session">
                  <View style={{ gap: 10 }}>
                    <View
                      style={[
                        styles.feedbackBar,
                        { backgroundColor: answerResult.isCorrect ? '#ECFDF5' : '#FEF2F2' },
                      ]}
                    >
                      <Ionicons
                        name={answerResult.isCorrect ? 'checkmark-circle' : 'close-circle'}
                        size={18}
                        color={answerResult.isCorrect ? palette.green : '#EF4444'}
                      />
                      <AppText weight="bold" size={14} color={answerResult.isCorrect ? palette.green : '#EF4444'}>
                        {answerResult.skipped
                          ? 'Skipped'
                          : answerResult.isCorrect
                            ? 'Correct!'
                            : `Correct answer: ${answerResult.correctNumeric ?? answerResult.correctLabels?.join(', ') ?? ''}`}
                      </AppText>
                    </View>
                    <Button
                      title={idx + 1 < questions.length ? 'Next question' : 'Finish session'}
                      onPress={handleNext}
                      loading={submitting}
                    />
                  </View>
                </PetAnchor>
              )}
            </View>
          </PetAnchor>
        </ScrollView>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  body: { padding: 18, paddingBottom: 48, gap: 14, maxWidth: 820, width: '100%', alignSelf: 'center' },
  progressRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  qCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    padding: 18,
    gap: 16,
  },
  hintBox: {
    flexDirection: 'row',
    gap: 8,
    padding: 12,
    borderRadius: radius.md,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  numericInput: {
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: radius.md,
    padding: 14,
    fontSize: 16,
    backgroundColor: '#F9FAFB',
    color: palette.ink,
  },
  optionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 13,
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: radius.md,
    borderWidth: 1.5,
  },
  optLabel: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  actions: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  feedbackBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: radius.md,
  },
  summaryCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    padding: 24,
    alignItems: 'center',
    gap: 12,
  },
  xpBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  todayGoalBox: {
    alignSelf: 'stretch',
    padding: 12,
    borderRadius: radius.md,
    backgroundColor: '#F9FAFB',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    gap: 8,
  },
  todayGoalHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
});
