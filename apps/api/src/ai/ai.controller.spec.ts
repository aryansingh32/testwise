import { AdminAiController, StudentAiController } from './ai.controller';
import { BadRequestException, NotFoundException } from '@nestjs/common';

describe('AiController', () => {
  let adminController: AdminAiController;
  let studentController: StudentAiController;
  let mockAi: {
    listModels: jest.Mock;
    generateQuestions: jest.Mock;
    enhanceQuestion: jest.Mock;
    summarizeProctoringReview: jest.Mock;
    explainQuestion: jest.Mock;
    generateHint: jest.Mock;
  };
  let mockPrisma: {
    subject: { findUnique: jest.Mock };
    topic: { findUnique: jest.Mock };
    exam: { findUnique: jest.Mock };
    question: { findUnique: jest.Mock };
    attempt: { findMany: jest.Mock };
    testQuestion: { findFirst: jest.Mock };
  };
  let mockAudit: {
    log: jest.Mock;
  };

  beforeEach(() => {
    mockAi = {
      listModels: jest.fn(),
      generateQuestions: jest.fn(),
      enhanceQuestion: jest.fn(),
      summarizeProctoringReview: jest.fn(),
      explainQuestion: jest.fn(),
      generateHint: jest.fn(),
    };
    mockPrisma = {
      subject: jest.fn() as never,
      topic: jest.fn() as never,
      exam: jest.fn() as never,
      question: jest.fn() as never,
      attempt: { findMany: jest.fn().mockResolvedValue([]) } as never,
      testQuestion: { findFirst: jest.fn().mockResolvedValue({ id: 'tq1' }) } as never,
    } as never;
    mockPrisma.subject = { findUnique: jest.fn() };
    mockPrisma.topic = { findUnique: jest.fn() };
    mockPrisma.exam = { findUnique: jest.fn() };
    mockPrisma.question = { findUnique: jest.fn() };
    mockAudit = { log: jest.fn().mockResolvedValue(undefined) };

    adminController = new AdminAiController(mockAi as never, mockPrisma as never, mockAudit as never);
    studentController = new StudentAiController(mockAi as never, mockPrisma as never);
  });

  describe('AdminAiController', () => {
    it('returns available models', async () => {
      mockAi.listModels.mockResolvedValue([{ id: 'gemini-3-8-flash' }]);
      const res = await adminController.models();
      expect(res).toEqual([{ id: 'gemini-3-8-flash' }]);
      expect(mockAi.listModels).toHaveBeenCalled();
    });

    it('generates questions for a valid subject', async () => {
      mockPrisma.subject.findUnique.mockResolvedValue({ id: 's1', nameEn: 'Mathematics' });
      mockPrisma.topic.findUnique.mockResolvedValue({ id: 't1', nameEn: 'Calculus' });
      mockAi.generateQuestions.mockResolvedValue([
        { textEn: 'What is d/dx of sin(x)?', options: [], correctLabels: ['A'] },
      ]);

      const res = await adminController.generateQuestions(
        {
          subjectId: 's1',
          topicId: 't1',
          difficulty: 'MEDIUM',
          type: 'MCQ_SINGLE',
          count: 1,
          language: 'BOTH',
        },
        { type: 'ADMIN', id: 'adm1' },
      );

      expect(res.count).toBe(1);
      expect(res.questions[0].textEn).toBe('What is d/dx of sin(x)?');
      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ action: 'ai.generate_questions' }),
      );
    });

    it('throws bad request when subject is not found', async () => {
      mockPrisma.subject.findUnique.mockResolvedValue(null);

      await expect(
        adminController.generateQuestions(
          {
            subjectId: 'nonexistent',
            difficulty: 'MEDIUM',
            type: 'MCQ_SINGLE',
            count: 1,
            language: 'BOTH',
          },
          { type: 'ADMIN', id: 'adm1' },
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('enhances a question draft', async () => {
      mockAi.enhanceQuestion.mockResolvedValue({
        textHi: 'अनुवाद',
        solutionEn: 'Detailed explanation',
      });

      const res = await adminController.enhanceQuestion({
        textEn: 'A car accelerates uniformly...',
        subjectName: 'Physics',
      });

      expect(res.textHi).toBe('अनुवाद');
      expect(mockAi.enhanceQuestion).toHaveBeenCalledWith(
        expect.objectContaining({ textEn: 'A car accelerates uniformly...' }),
      );
    });

    it('summarizes proctoring review', async () => {
      mockAi.summarizeProctoringReview.mockResolvedValue({
        summary: 'Low risk candidate',
        riskAssessment: 'LOW',
      });

      const res = await adminController.proctoringSummary({
        candidateName: 'Rahul',
        flags: [{ type: 'APP_SWITCH', severity: 'LOW' }],
        trustScore: 95,
      });

      expect(res.riskAssessment).toBe('LOW');
      expect(mockAi.summarizeProctoringReview).toHaveBeenCalledWith(
        expect.objectContaining({ candidateName: 'Rahul', trustScore: 95 }),
      );
    });
  });

  describe('StudentAiController', () => {
    it('explains a question', async () => {
      mockPrisma.question.findUnique.mockResolvedValue({
        id: 'q1',
        status: 'APPROVED',
        textEn: 'What is 2+2?',
        options: [{ label: 'A', textEn: '4', textHi: '4' }],
        correctLabels: ['A'],
        solutionEn: '2+2=4',
      });
      mockAi.explainQuestion.mockResolvedValue({
        explanation: 'Addition of two 2s gives 4',
        conceptKey: 'Basic Arithmetic',
      });

      const res = await studentController.explain({ id: 'u1' } as never, 'q1', { language: 'EN', selectedLabel: 'A' });
      expect(res.explanation).toBe('Addition of two 2s gives 4');
      expect(mockAi.explainQuestion).toHaveBeenCalledWith(
        expect.objectContaining({ questionText: 'What is 2+2?', correctLabels: ['A'] }),
      );
    });

    it('throws not found if question does not exist for explanation', async () => {
      mockPrisma.question.findUnique.mockResolvedValue(null);
      await expect(studentController.explain({ id: 'u1' } as never, 'missing', { language: 'EN' })).rejects.toThrow(
        NotFoundException,
      );
    });

    it('generates a hint for a question', async () => {
      mockPrisma.question.findUnique.mockResolvedValue({
        id: 'q1',
        status: 'APPROVED',
        textEn: 'What is the capital of France?',
        options: [],
      });
      mockAi.generateHint.mockResolvedValue({
        hint: 'It is known as the City of Light.',
      });

      const res = await studentController.hint({ id: 'u1' } as never, 'q1', { language: 'EN' });
      expect(res.hint).toContain('City of Light');
      expect(mockAi.generateHint).toHaveBeenCalled();
    });
  });
});

