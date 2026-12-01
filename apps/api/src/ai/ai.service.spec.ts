import { AiService } from './ai.service';

describe('AiService', () => {
  let service: AiService;
  let mockConfig: { get: jest.Mock };
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.COARENA_API_KEY;

  beforeEach(() => {
    process.env.COARENA_API_KEY = 'test-only-key';
    mockConfig = {
      get: jest.fn().mockResolvedValue({ model: 'gemini-3-8-flash' }),
    };
    service = new AiService(mockConfig as never);
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.COARENA_API_KEY;
    else process.env.COARENA_API_KEY = originalKey;
  });

  it('never calls the provider without an explicitly configured key', async () => {
    delete process.env.COARENA_API_KEY;
    globalThis.fetch = jest.fn();
    await expect(service.chatCompletion({ messages: [{ role: 'user', content: 'Hello' }] })).rejects.toThrow('unavailable');
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it('does not expose provider error bodies to clients', async () => {
    globalThis.fetch = jest.fn().mockResolvedValue({ ok: false, status: 500, text: async () => 'private-provider-debug-data' });
    await expect(service.chatCompletion({ messages: [] })).rejects.toThrow('AI completion service is unavailable');
  });

  it('lists models from Coarena API', async () => {
    const mockModels = [
      { id: 'gemini-3-8-flash', display_name: 'Gemini 3.8 Flash' },
      { id: 'deepseek-v4-1-flash-1017', display_name: 'DeepSeek V4.1 Flash 1017' },
    ];
    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: mockModels }),
    });

    const models = await service.listModels();
    expect(models).toHaveLength(2);
    expect(models[0].id).toBe('gemini-3-8-flash');
    expect(globalThis.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/models'),
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: expect.stringContaining('Bearer '),
        }),
      }),
    );
  });

  it('executes chat completion with Coarena model API', async () => {
    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [
          { message: { content: '{"answer": 42}' } },
        ],
      }),
    });

    const res = await service.chatCompletion({
      messages: [{ role: 'user', content: 'What is 6 * 7?' }],
      model: 'gemini-3-8-flash',
    });

    expect(res).toBe('{"answer": 42}');
    expect(globalThis.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/chat/completions'),
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          'Content-Type': 'application/json',
          Authorization: expect.stringContaining('Bearer '),
        }),
      }),
    );
  });

  it('generates structured exam questions matching Testwise schema', async () => {
    const mockQuestionsResponse = {
      questions: [
        {
          textEn: 'What is the SI unit of force?',
          textHi: 'बल का SI मात्रक क्या है?',
          type: 'MCQ_SINGLE',
          difficulty: 'EASY',
          options: [
            { label: 'A', textEn: 'Newton', textHi: 'न्यूटन' },
            { label: 'B', textEn: 'Joule', textHi: 'जूल' },
            { label: 'C', textEn: 'Pascal', textHi: 'पास्कल' },
            { label: 'D', textEn: 'Watt', textHi: 'वाट' },
          ],
          correctLabels: ['A'],
          solutionEn: 'Newton (N) is the SI unit of force, named after Sir Isaac Newton.',
          solutionHi: 'बल का SI मात्रक न्यूटन (N) है।',
          marks: 1,
          negativeMarks: 0,
          tags: ['physics', 'units'],
        },
      ],
    };

    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [
          { message: { content: JSON.stringify(mockQuestionsResponse) } },
        ],
      }),
    });

    const result = await service.generateQuestions({
      subjectName: 'Physics',
      topicName: 'Units & Measurements',
      difficulty: 'EASY',
      count: 1,
    });

    expect(result).toHaveLength(1);
    expect(result[0].textEn).toBe('What is the SI unit of force?');
    expect(result[0].options).toHaveLength(4);
    expect(result[0].correctLabels).toEqual(['A']);
  });

  it('explains a question with student doubt resolution', async () => {
    const mockExplanation = {
      explanation: 'Option A is correct because Newton is defined as kg*m/s^2.',
      conceptKey: 'Newton Second Law of Motion',
      stepByStep: ['Recall F = m*a', 'm is in kg, a is in m/s^2', '1 N = 1 kg*m/s^2'],
      commonMistake: 'Joule is for energy or work, not force.',
    };

    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [
          { message: { content: JSON.stringify(mockExplanation) } },
        ],
      }),
    });

    const result = await service.explainQuestion({
      questionText: 'What is the unit of force?',
      correctLabels: ['A'],
      selectedLabel: 'B',
      options: [
        { label: 'A', text: 'Newton' },
        { label: 'B', text: 'Joule' },
      ],
    });

    expect(result.isCorrect).toBe(false);
    expect(result.explanation).toContain('Option A is correct');
    expect(result.conceptKey).toBe('Newton Second Law of Motion');
  });

  it('generates a socratic hint for practice', async () => {
    const mockHint = {
      hint: 'Think about mass multiplied by acceleration.',
      keyFormulaOrConcept: 'F = m * a',
    };

    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [
          { message: { content: JSON.stringify(mockHint) } },
        ],
      }),
    });

    const result = await service.generateHint({
      questionText: 'Calculate force given mass 2kg and acceleration 3m/s^2',
    });

    expect(result.hint).toContain('Think about mass');
    expect(result.keyFormulaOrConcept).toBe('F = m * a');
  });

  it('handles markdown code fences in model output gracefully', async () => {
    const jsonWithFences = '```json\n{"questions": [{"textEn": "Q1", "options": [], "correctLabels": ["A"]}]}\n```';

    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [
          { message: { content: jsonWithFences } },
        ],
      }),
    });

    const result = await service.generateQuestions({
      subjectName: 'Math',
      count: 1,
    });

    expect(result).toHaveLength(1);
    expect(result[0].textEn).toBe('Q1');
  });

  it('throws service unavailable when Coarena API returns an error', async () => {
    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 500,
      text: async () => 'Internal Server Error',
    });

    await expect(service.chatCompletion({ messages: [{ role: 'user', content: 'test' }] })).rejects.toThrow(
      'AI completion service is unavailable',
    );
  });
});

