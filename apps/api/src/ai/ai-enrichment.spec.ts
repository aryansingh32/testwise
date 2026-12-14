import { BadRequestException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { computeCanonicalHash } from '@testwise/shared';
import { AdminAiController } from './ai.controller';
import {
  AiEnrichmentService,
  getTranslationPriorityRank,
  verifyMathSegmentsPreserved,
} from './ai-enrichment.service';

describe('AiEnrichmentService', () => {
  let service: AiEnrichmentService;
  let mockAi: { chatCompletion: jest.Mock };
  let mockPrisma: any;
  let mockAudit: { log: jest.Mock };

  beforeEach(() => {
    mockAi = {
      chatCompletion: jest.fn(),
    };
    mockAudit = {
      log: jest.fn().mockResolvedValue(undefined),
    };
    mockPrisma = {
      question: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
        update: jest.fn(),
      },
      questionOption: {
        updateMany: jest.fn(),
      },
      questionClassification: {
        create: jest.fn(),
        update: jest.fn(),
      },
      questionTranslation: {
        upsert: jest.fn(),
        findMany: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
      },
      questionRelation: {
        upsert: jest.fn(),
      },
      subject: {
        findMany: jest.fn().mockResolvedValue([{ id: 'sub-phy', slug: 'physics', nameEn: 'Physics' }]),
      },
      chapter: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'chap-ac', subjectId: 'sub-phy', slug: 'alternating-current', nameEn: 'Alternating Current' },
        ]),
      },
      topic: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'top-reactance', subjectId: 'sub-phy', chapterId: 'chap-ac', slug: 'reactance', nameEn: 'Reactance' },
        ]),
      },
      subtopic: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'subtop-cap', topicId: 'top-reactance', slug: 'capacitive-reactance', nameEn: 'Capacitive Reactance' },
        ]),
      },
      $transaction: jest.fn(async (cb: (tx: any) => Promise<any>) => cb(mockPrisma)),
    };

    service = new AiEnrichmentService(mockAi as never, mockPrisma as never, mockAudit as never);
  });

  describe('graceful error handling when COARENA_API_KEY is missing or AI fails', () => {
    it('does not corrupt DB records when AiService throws ServiceUnavailableException', async () => {
      mockPrisma.question.findUnique.mockResolvedValue({
        id: 'q1',
        type: 'MCQ_SINGLE',
        difficulty: 'MEDIUM',
        subjectId: 'sub-phy',
        textEn: 'Find reactance of a $40 \\mu F$ capacitor.',
        correctLabels: ['B'],
        options: [{ label: 'A', textEn: '$10\\,\\Omega$' }, { label: 'B', textEn: '$79.6\\,\\Omega$' }],
        classifications: [],
        tags: [],
      });
      mockAi.chatCompletion.mockRejectedValue(
        new ServiceUnavailableException('AI features are not configured'),
      );

      const clsRes = await service.classifyQuestion('q1');
      const solRes = await service.generateRichSolution('q1');
      const trRes = await service.translateQuestionToHindi('q1');

      expect(clsRes.ok).toBe(false);
      expect(clsRes.status).toBe('AI_UNAVAILABLE');
      expect(solRes.ok).toBe(false);
      expect(solRes.status).toBe('AI_UNAVAILABLE');
      expect(trRes.ok).toBe(false);
      expect(trRes.status).toBe('AI_UNAVAILABLE');

      expect(mockPrisma.questionClassification.create).not.toHaveBeenCalled();
      expect(mockPrisma.question.update).not.toHaveBeenCalled();
      expect(mockPrisma.questionTranslation.upsert).not.toHaveBeenCalled();
    });

    it('throws NotFoundException when question does not exist', async () => {
      mockPrisma.question.findUnique.mockResolvedValue(null);
      await expect(service.classifyQuestion('missing')).rejects.toThrow(NotFoundException);
      await expect(service.generateRichSolution('missing')).rejects.toThrow(NotFoundException);
      await expect(service.translateQuestionToHindi('missing')).rejects.toThrow(NotFoundException);
    });
  });

  describe('classifyQuestion', () => {
    it('saves VERIFIED classification when confidence >= 0.85', async () => {
      mockPrisma.question.findUnique.mockResolvedValue({
        id: 'q1',
        type: 'MCQ_SINGLE',
        examId: 'ex-neet',
        subjectId: 'sub-phy',
        chapterId: null,
        topicId: null,
        subtopicId: null,
        textEn: 'Find capacitive reactance at 50 Hz',
        options: [],
        classifications: [],
        exam: { id: 'ex-neet', slug: 'neet', nameEn: 'NEET UG' },
        subject: { id: 'sub-phy', slug: 'physics', nameEn: 'Physics' },
      });
      mockPrisma.questionClassification.create.mockResolvedValue({ id: 'cls-1' });
      mockAi.chatCompletion.mockResolvedValue(
        JSON.stringify({
          subjectId: 'sub-phy',
          chapterId: 'chap-ac',
          topicId: 'top-reactance',
          subtopicId: 'subtop-cap',
          confidence: 0.93,
          evidence: 'Mentions capacitive reactance and 50 Hz AC frequency',
        }),
      );

      const res = await service.classifyQuestion('q1');

      expect(res.ok).toBe(true);
      expect(res.status).toBe('VERIFIED');
      expect(res.classification?.status).toBe('VERIFIED');
      expect(res.classification?.isPrimary).toBe(true);
      expect(mockPrisma.questionClassification.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          questionId: 'q1',
          method: 'AI',
          status: 'VERIFIED',
          chapterId: 'chap-ac',
          topicId: 'top-reactance',
          subtopicId: 'subtop-cap',
          confidence: 0.93,
        }),
      });
      expect(mockPrisma.question.update).toHaveBeenCalledWith({
        where: { id: 'q1' },
        data: expect.objectContaining({
          chapterId: 'chap-ac',
          topicId: 'top-reactance',
          subtopicId: 'subtop-cap',
        }),
      });
    });

    it('saves PENDING classification when confidence < 0.85 and leaves Question taxonomy unchanged', async () => {
      mockPrisma.question.findUnique.mockResolvedValue({
        id: 'q2',
        type: 'MCQ_SINGLE',
        examId: null,
        subjectId: 'sub-phy',
        textEn: 'Ambiguous physics question',
        options: [],
        classifications: [],
      });
      mockPrisma.questionClassification.create.mockResolvedValue({ id: 'cls-2' });
      mockAi.chatCompletion.mockResolvedValue(
        JSON.stringify({
          subjectId: 'sub-phy',
          chapterId: 'chap-ac',
          topicId: null,
          subtopicId: null,
          confidence: 0.72,
          evidence: 'Partial match',
        }),
      );

      const res = await service.classifyQuestion('q2');

      expect(res.ok).toBe(true);
      expect(res.status).toBe('PENDING');
      expect(res.classification?.isPrimary).toBe(false);
      expect(mockPrisma.question.update).not.toHaveBeenCalled();
    });

    it('never overwrites an existing VERIFIED HUMAN classification', async () => {
      mockPrisma.question.findUnique.mockResolvedValue({
        id: 'q3',
        type: 'MCQ_SINGLE',
        subjectId: 'sub-phy',
        textEn: 'Human verified question',
        options: [],
        classifications: [{ id: 'cls-human', method: 'HUMAN', status: 'VERIFIED', isPrimary: true }],
      });

      const res = await service.classifyQuestion('q3');

      expect(res.ok).toBe(true);
      expect(res.skipped).toBe(true);
      expect(res.status).toBe('PRESERVED_HUMAN');
      expect(mockAi.chatCompletion).not.toHaveBeenCalled();
      expect(mockPrisma.questionClassification.create).not.toHaveBeenCalled();
      expect(mockPrisma.questionClassification.update).not.toHaveBeenCalled();
    });
  });

  describe('generateRichSolution + Answer-Key Challenge Guard', () => {
    it('withholds supplied key from AI prompt and flags ai-key-disputed when AI disagrees', async () => {
      mockPrisma.question.findUnique.mockResolvedValue({
        id: 'q-bad-key',
        type: 'MCQ_SINGLE',
        difficulty: 'MEDIUM',
        textEn: 'What is $2 + 2$?',
        correctLabels: ['D'], // Wrong key in source!
        correctNumeric: null,
        numericTolerance: null,
        answerSpec: null,
        solutionEn: 'Source claims D is right',
        expectedTimeSec: 45,
        tags: ['math'],
        reviewNote: null,
        options: [
          { label: 'A', textEn: '4' },
          { label: 'B', textEn: '5' },
          { label: 'C', textEn: '6' },
          { label: 'D', textEn: '7' },
        ],
        exam: { nameEn: 'SSC CGL' },
        subject: { nameEn: 'Quant' },
      });
      mockAi.chatCompletion.mockResolvedValue(
        JSON.stringify({
          computedLabels: ['A'],
          computedNumeric: null,
          reasoningSummary: '2 + 2 equals 4, which is option A, not D.',
          solutionDetails: {
            stepByStep: [{ stepNumber: 1, content: '2 + 2 = 4' }],
          },
        }),
      );

      const res = await service.generateRichSolution('q-bad-key');

      // Verify prompt did NOT reveal the supplied answer key!
      const promptArgs = mockAi.chatCompletion.mock.calls[0][0];
      const userPrompt = promptArgs.messages[1].content as string;
      expect(userPrompt).not.toContain('Source claims D is right');
      expect(userPrompt).not.toContain('correctLabels');

      expect(res.ok).toBe(true);
      expect(res.disputed).toBe(true);
      expect(res.contentVerified).toBe(false);
      expect(res.keyChallenge).toEqual({
        disagrees: true,
        aiAnswer: ['A'],
        sourceAnswer: ['D'],
        reason: '2 + 2 equals 4, which is option A, not D.',
      });
      expect(res.solutionDetails).toBeUndefined();

      expect(mockPrisma.question.update).toHaveBeenCalledWith({
        where: { id: 'q-bad-key' },
        data: expect.objectContaining({
          tags: ['math', 'ai-key-disputed'],
          contentVerified: false,
          reviewNote: expect.stringContaining('[AI Key Dispute]'),
        }),
      });
      // Ensure it NEVER wrote solutionDetails defending the wrong key
      const updateData = mockPrisma.question.update.mock.calls[0][0].data;
      expect(updateData.solutionDetails).toBeUndefined();
    });

    it('supports NUMERIC answerSpec evaluation and persists rich SolutionDetails when consistent', async () => {
      mockPrisma.question.findUnique.mockResolvedValue({
        id: 'q-num-ok',
        type: 'NUMERIC',
        difficulty: 'MEDIUM',
        textEn: 'Find $I_{rms}$ if $V=200V, C=40\\mu F, f=50Hz$.',
        correctLabels: [],
        correctNumeric: 2.51,
        numericTolerance: 0.05,
        answerSpec: { kind: 'NUMERIC_TOLERANCE', value: 2.51, tolerance: 0.05 },
        solutionEn: null,
        expectedTimeSec: 60,
        tags: [],
        options: [],
        exam: { nameEn: 'JEE Main' },
        subject: { nameEn: 'Physics' },
      });
      mockAi.chatCompletion.mockResolvedValue(
        JSON.stringify({
          computedLabels: [],
          computedNumeric: 2.512,
          reasoningSummary: 'I_rms = V * 2 * pi * f * C = 2.512 A',
          estimatedDifficulty: 'HARD',
          expectedTimeSec: 95,
          misconceptionTags: ['forgot-2pi-factor', 'microfarad-unit-error'],
          solutionDetails: {
            stepByStep: [
              { stepNumber: 1, title: 'Formula', content: '$I_{rms} = V_{rms} C \\omega$' },
              { stepNumber: 2, title: 'Substitute', content: '$200 \\times 40\\times 10^{-6} \\times 100\\pi = 2.512\\text{ A}$' },
            ],
            shortcutMethod: { title: 'Order of magnitude', content: '$0.8\\pi \\approx 2.51$', timeSavedSec: 25 },
            conceptAndFormula: {
              summary: 'Capacitive reactance in AC circuits',
              keyFormulas: ['X_C = 1 / (2\\pi f C)', 'I_{rms} = V_{rms} / X_C'],
            },
            whyOthersIncorrect: null,
            commonMistakes: ['Using f instead of 2*pi*f'],
            hints: [{ level: 1, text: 'Recall capacitive reactance depends on angular frequency.' }],
          },
        }),
      );

      const res = await service.generateRichSolution('q-num-ok');

      expect(res.ok).toBe(true);
      expect(res.disputed).toBe(false);
      expect(res.keyChallenge?.disagrees).toBe(false);
      expect(res.estimatedDifficulty).toBe('HARD');
      expect(res.expectedTimeSec).toBe(95);
      expect(res.misconceptionTags).toEqual(['forgot-2pi-factor', 'microfarad-unit-error']);
      expect(res.solutionDetails?.stepByStep).toHaveLength(2);
      expect(mockPrisma.question.update).toHaveBeenCalledWith({
        where: { id: 'q-num-ok' },
        data: expect.objectContaining({
          estimatedDifficulty: 'HARD',
          expectedTimeSec: 95,
          misconceptionTags: ['forgot-2pi-factor', 'microfarad-unit-error'],
          solutionDetails: expect.objectContaining({
            stepByStep: expect.any(Array),
            shortcutMethod: expect.objectContaining({ timeSavedSec: 25 }),
          }),
        }),
      });
    });
  });

  describe('Hindi Translation Pipeline & Math Preservation', () => {
    it('ranks translation priorities: SSC CGL/CHSL questions -> SSC solutions -> JEE/NEET/IAT -> remaining', () => {
      const sscCglQ = getTranslationPriorityRank('ssc-cgl', { hasTextHi: false });
      const sscChslQ = getTranslationPriorityRank('ssc-chsl', { hasTextHi: false });
      const sscSol = getTranslationPriorityRank('ssc-cgl', { hasTextHi: true, hasSolutionEn: true, hasSolutionHi: false });
      const neetQ = getTranslationPriorityRank('neet', { hasTextHi: false });
      const gateQ = getTranslationPriorityRank('gate-cs', { hasTextHi: false });

      expect(sscCglQ.tier).toBe(2);
      expect(sscChslQ.tier).toBe(2);
      expect(sscCglQ.subRank).toBeLessThan(sscChslQ.subRank);
      expect(sscSol.tier).toBe(3);
      expect(neetQ.tier).toBe(4);
      expect(gateQ.tier).toBe(5);
      expect(sscCglQ.tier).toBeLessThan(sscSol.tier);
      expect(sscSol.tier).toBeLessThan(neetQ.tier);
      expect(neetQ.tier).toBeLessThan(gateQ.tier);
    });

    it('verifyMathSegmentsPreserved catches dropped or altered LaTeX segments', () => {
      expect(verifyMathSegmentsPreserved('Solve $x^2 + 1 = 5$ for $x$.', '$x$ के लिए $x^2 + 1 = 5$ हल करें।', 'text').ok).toBe(true);
      expect(verifyMathSegmentsPreserved('Solve $x^2 + 1 = 5$ for $x$.', 'x के लिए हल करें।', 'text').ok).toBe(false);
      expect(verifyMathSegmentsPreserved('Area is $\\pi r^2$.', 'क्षेत्रफल $\\pi r^3$ है।', 'text').ok).toBe(false);
    });

    it('rejects translation without DB write when math $...$ segments are lost or altered', async () => {
      mockPrisma.question.findUnique.mockResolvedValue({
        id: 'q-math',
        textEn: 'If $x^2 + y^2 = 25$, find $x$.',
        solutionEn: 'Using $x^2 = 25 - y^2$, we get $x = 3$.',
        options: [{ label: 'A', textEn: '$3$', sortOrder: 1 }],
        exam: { slug: 'ssc-cgl', nameEn: 'SSC CGL' },
        subject: { slug: 'quant', nameEn: 'Quant' },
      });
      mockAi.chatCompletion.mockResolvedValue(
        JSON.stringify({
          textHi: 'यदि x^2 + y^2 = 25, तो x ज्ञात करें।', // Missing $...$ delimiters!
          options: [{ label: 'A', textHi: '$3$' }],
          solutionHi: 'हल: $x = 3$।',
        }),
      );

      const res = await service.translateQuestionToHindi('q-math');

      expect(res.ok).toBe(false);
      expect(res.status).toBe('MATH_MISMATCH');
      expect(res.mathVerified).toBe(false);
      expect(res.mathIssues?.length).toBeGreaterThan(0);
      expect(mockPrisma.questionTranslation.upsert).not.toHaveBeenCalled();
    });

    it('saves AI_DRAFT into QuestionTranslation with matching sourceHash and does NOT mutate Question', async () => {
      const textEn = 'Find the value of $x + 2 = 5$.';
      mockPrisma.question.findUnique.mockResolvedValue({
        id: 'q-tr-1',
        textEn,
        solutionEn: 'Subtract 2: $x = 3$.',
        options: [
          { label: 'A', textEn: '$3$', sortOrder: 1 },
          { label: 'B', textEn: '$5$', sortOrder: 2 },
        ],
        exam: { slug: 'ssc-cgl', nameEn: 'SSC CGL' },
        subject: { slug: 'quant', nameEn: 'Quant' },
      });
      mockPrisma.questionTranslation.upsert.mockResolvedValue({ id: 'tr-1', status: 'AI_DRAFT' });
      mockAi.chatCompletion.mockResolvedValue(
        JSON.stringify({
          textHi: '$x + 2 = 5$ का मान ज्ञात कीजिए।',
          options: [
            { label: 'A', textHi: '$3$' },
            { label: 'B', textHi: '$5$' },
          ],
          solutionHi: '2 घटाने पर: $x = 3$।',
        }),
      );

      const res = await service.translateQuestionToHindi('q-tr-1');

      expect(res.ok).toBe(true);
      expect(res.status).toBe('AI_DRAFT');
      expect(res.mathVerified).toBe(true);
      expect(res.sourceHash).toBe(computeCanonicalHash(textEn));
      expect(mockPrisma.questionTranslation.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { questionId_language: { questionId: 'q-tr-1', language: 'HI' } },
          create: expect.objectContaining({
            language: 'HI',
            status: 'AI_DRAFT',
            sourceHash: computeCanonicalHash(textEn),
          }),
        }),
      );
      // Critical guard: Question table must NEVER be updated during AI draft translation
      expect(mockPrisma.question.update).not.toHaveBeenCalled();
      expect(mockPrisma.questionOption.updateMany).not.toHaveBeenCalled();
    });

    it('reviewTranslation APPROVE copies Hindi text onto Question & Options WITHOUT altering Question.status or contentVerified', async () => {
      const stem = 'Find $x$.';
      mockPrisma.questionTranslation.findUnique.mockResolvedValue({
        id: 'tr-1',
        questionId: 'q-tr-1',
        language: 'HI',
        status: 'AI_DRAFT',
        text: '$x$ ज्ञात करें।',
        optionsJson: [
          { label: 'A', textHi: '$3$' },
          { label: 'B', textHi: '$5$' },
        ],
        solutionText: 'हल: $x = 3$।',
        sourceHash: computeCanonicalHash(stem),
        question: {
          id: 'q-tr-1',
          textEn: stem,
          status: 'DRAFT',
          contentVerified: false,
          options: [
            { id: 'o1', label: 'A', textEn: '$3$' },
            { id: 'o2', label: 'B', textEn: '$5$' },
          ],
        },
      });
      mockPrisma.questionTranslation.update.mockResolvedValue({ id: 'tr-1', status: 'APPROVED' });

      const res = await service.reviewTranslation(
        'tr-1',
        { action: 'APPROVE', note: 'Verified math & grammar' },
        { type: 'ADMIN', id: 'admin-1' },
      );

      expect(res.ok).toBe(true);
      expect(res.translation.status).toBe('APPROVED');
      expect(mockPrisma.question.update).toHaveBeenCalledWith({
        where: { id: 'q-tr-1' },
        data: {
          textHi: '$x$ ज्ञात करें।',
          solutionHi: 'हल: $x = 3$।',
        },
      });
      // Ensure Question.status and Question.contentVerified were NOT passed in update!
      const qUpdateData = mockPrisma.question.update.mock.calls[0][0].data;
      expect(qUpdateData.status).toBeUndefined();
      expect(qUpdateData.contentVerified).toBeUndefined();

      expect(mockPrisma.questionOption.updateMany).toHaveBeenCalledTimes(2);
      expect(mockAudit.log).toHaveBeenCalledWith(
        { type: 'ADMIN', id: 'admin-1' },
        expect.objectContaining({ action: 'ai.translation.approve', entityId: 'tr-1' }),
        expect.anything(),
      );
    });

    it('reviewTranslation REJECT updates translation status only and does not copy to Question', async () => {
      mockPrisma.questionTranslation.findUnique.mockResolvedValue({
        id: 'tr-2',
        questionId: 'q-tr-2',
        status: 'AI_DRAFT',
        sourceHash: 'abc',
        question: { id: 'q-tr-2', textEn: 'Test', options: [] },
      });
      mockPrisma.questionTranslation.update.mockResolvedValue({ id: 'tr-2', status: 'REJECTED' });

      const res = await service.reviewTranslation('tr-2', { action: 'REJECT', note: 'Awkward phrasing' }, 'admin-1');

      expect(res.translation.status).toBe('REJECTED');
      expect(mockPrisma.question.update).not.toHaveBeenCalled();
      expect(mockPrisma.questionOption.updateMany).not.toHaveBeenCalled();
      expect(mockAudit.log).toHaveBeenCalledWith(
        { type: 'ADMIN', id: 'admin-1' },
        expect.objectContaining({ action: 'ai.translation.reject', entityId: 'tr-2' }),
      );
    });

    it('reviewTranslation APPROVE blocks stale translation if English stem changed', async () => {
      mockPrisma.questionTranslation.findUnique.mockResolvedValue({
        id: 'tr-stale',
        questionId: 'q-stale',
        status: 'AI_DRAFT',
        text: 'पुराना प्रश्न',
        optionsJson: [],
        sourceHash: computeCanonicalHash('Original English stem'),
        question: {
          id: 'q-stale',
          textEn: 'Edited English stem!',
          options: [],
        },
      });

      await expect(
        service.reviewTranslation('tr-stale', { action: 'APPROVE' }, 'admin-1'),
      ).rejects.toThrow(BadRequestException);
      expect(mockPrisma.question.update).not.toHaveBeenCalled();
    });

    it('getTranslationQueue sorts items by Wave 2D priority and paginates', async () => {
      const now = new Date('2026-12-01T00:00:00Z');
      mockPrisma.questionTranslation.findMany.mockResolvedValue([
        {
          id: 'tr-gate',
          createdAt: now,
          question: { id: 'q-g', textHi: null, solutionEn: null, solutionHi: null, exam: { slug: 'gate-cs', nameEn: 'GATE' } },
        },
        {
          id: 'tr-neet',
          createdAt: now,
          question: { id: 'q-n', textHi: null, solutionEn: null, solutionHi: null, exam: { slug: 'neet', nameEn: 'NEET' } },
        },
        {
          id: 'tr-ssc-cgl',
          createdAt: now,
          question: { id: 'q-s', textHi: null, solutionEn: 'sol', solutionHi: null, exam: { slug: 'ssc-cgl', nameEn: 'SSC CGL' } },
        },
      ]);

      const queue = await service.getTranslationQueue({ status: 'AI_DRAFT', page: 1, pageSize: 2 });
      expect(queue.total).toBe(3);
      expect(queue.totalPages).toBe(2);
      expect(queue.items.map((i: any) => i.id)).toEqual(['tr-ssc-cgl', 'tr-neet']);
    });
  });

  describe('linkSimilarQuestions', () => {
    it('creates validated QuestionRelation edges for same-topic/chapter canonical candidates', async () => {
      mockPrisma.question.findUnique.mockResolvedValue({
        id: 'q-base',
        difficulty: 'MEDIUM',
        type: 'MCQ_SINGLE',
        subjectId: 'sub-phy',
        chapterId: 'chap-ac',
        topicId: 'top-reactance',
        textEn: 'Find capacitive reactance.',
        subject: { nameEn: 'Physics' },
        chapter: { nameEn: 'AC' },
        topic: { nameEn: 'Reactance' },
      });
      mockPrisma.question.findMany.mockResolvedValue([
        { id: 'q-cand-1', difficulty: 'MEDIUM', type: 'MCQ_SINGLE', textEn: 'Find inductive reactance.', chapterId: 'chap-ac', topicId: 'top-reactance' },
        { id: 'q-cand-2', difficulty: 'HARD', type: 'NUMERIC', textEn: 'Find RLC impedance at resonance.', chapterId: 'chap-ac', topicId: 'top-reactance' },
      ]);
      mockAi.chatCompletion.mockResolvedValue(
        JSON.stringify({
          relations: [
            { relatedQuestionId: 'q-cand-1', relationType: 'SIMILAR', score: 0.9, reason: 'Parallel reactance concept' },
            { relatedQuestionId: 'q-cand-2', relationType: 'PROGRESSIVE', score: 0.84, reason: 'Extends reactance to full RLC' },
            { relatedQuestionId: 'hallucinated-id', relationType: 'SIMILAR', score: 0.99, reason: 'Ignore me' },
          ],
        }),
      );

      const res = await service.linkSimilarQuestions('q-base');

      expect(res.ok).toBe(true);
      expect(res.createdCount).toBe(2);
      expect(res.relations).toHaveLength(2);
      expect(mockPrisma.questionRelation.upsert).toHaveBeenCalledTimes(2);
    });
  });

  describe('AdminAiController Wave 2D endpoints', () => {
    it('routes batch, queue, review, and relation linking endpoints cleanly with auditing', async () => {
      const mockEnrichment = {
        classifyBatch: jest.fn().mockResolvedValue({ total: 1, succeeded: 1, failed: 0, dryRun: false, results: [] }),
        generateSolutionsBatch: jest.fn().mockResolvedValue({ total: 1, succeeded: 1, disputed: 0, failed: 0, dryRun: false, results: [] }),
        translateBatch: jest.fn().mockResolvedValue({ total: 1, succeeded: 1, failed: 0, dryRun: false, results: [] }),
        getTranslationQueue: jest.fn().mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20, totalPages: 1 }),
        reviewTranslation: jest.fn().mockResolvedValue({ ok: true, action: 'APPROVE' }),
        linkSimilarQuestions: jest.fn().mockResolvedValue({ ok: true, questionId: 'q1', createdCount: 2, relations: [] }),
      };

      const ctrl = new AdminAiController(mockAi as never, mockPrisma as never, mockAudit as never, mockEnrichment as never);
      const actor = { type: 'ADMIN' as const, id: 'adm-1' };

      await ctrl.classifyBatch({ questionIds: ['q1'], dryRun: false }, actor);
      await ctrl.solutionsBatch({ questionIds: ['q1'], dryRun: false }, actor);
      await ctrl.translateBatch({ priorityExam: 'ssc-cgl', limit: 10, dryRun: false }, actor);
      await ctrl.getTranslationQueue({ priorityExam: 'ssc-cgl', status: 'AI_DRAFT', page: 1, pageSize: 20 });
      await ctrl.reviewTranslation('tr-1', { action: 'APPROVE', note: 'Looks good' }, actor);
      await ctrl.linkRelations('q1', { maxLinks: 5, dryRun: false }, actor);

      expect(mockEnrichment.classifyBatch).toHaveBeenCalledWith(['q1'], false);
      expect(mockEnrichment.generateSolutionsBatch).toHaveBeenCalledWith(['q1'], false);
      expect(mockEnrichment.translateBatch).toHaveBeenCalledWith({
        questionIds: undefined,
        priorityExam: 'ssc-cgl',
        limit: 10,
        dryRun: false,
      });
      expect(mockEnrichment.getTranslationQueue).toHaveBeenCalledWith({
        priorityExam: 'ssc-cgl',
        status: 'AI_DRAFT',
        page: 1,
        pageSize: 20,
      });
      expect(mockEnrichment.reviewTranslation).toHaveBeenCalledWith('tr-1', { action: 'APPROVE', note: 'Looks good' }, actor);
      expect(mockEnrichment.linkSimilarQuestions).toHaveBeenCalledWith('q1', { maxLinks: 5, dryRun: false });
      expect(mockAudit.log).toHaveBeenCalledTimes(4);
    });
  });
});
