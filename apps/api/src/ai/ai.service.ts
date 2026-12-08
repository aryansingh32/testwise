import { Injectable, Logger, BadRequestException, ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import { CONFIG_REGISTRY } from '@testwise/shared';
import { AppConfigService } from '../app-config/app-config.service';

export interface CoarenaModel {
  id: string;
  display_name?: string;
  owned_by?: string;
  max_input_tokens?: number;
  max_tokens?: number;
  description?: string;
}

export interface GeneratedQuestionItem {
  textEn: string;
  textHi?: string | null;
  type: 'MCQ_SINGLE' | 'MCQ_MULTI' | 'NUMERIC';
  difficulty: 'EASY' | 'MEDIUM' | 'HARD';
  options: { label: 'A' | 'B' | 'C' | 'D' | 'E' | 'F'; textEn: string; textHi?: string | null }[];
  correctLabels: ('A' | 'B' | 'C' | 'D' | 'E' | 'F')[];
  correctNumeric?: number | null;
  solutionEn?: string | null;
  solutionHi?: string | null;
  marks: number;
  negativeMarks: number;
  tags: string[];
}

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);

  constructor(private readonly config: AppConfigService) {}

  private get apiKey(): string {
    const key = process.env.COARENA_API_KEY?.trim();
    if (!key) throw new ServiceUnavailableException('AI features are not configured');
    return key;
  }

  private get baseUrl(): string {
    return (process.env.COARENA_BASE_URL || 'https://coarena.ai/api/v1').replace(/\/+$/, '');
  }

  private get anthropicBaseUrl(): string {
    return (process.env.COARENA_ANTHROPIC_BASE_URL || 'https://coarena.ai/api').replace(/\/+$/, '');
  }

  private async getSettings() {
    const defaults = {
      ...CONFIG_REGISTRY['ai.settings'].default,
      model: process.env.COARENA_MODEL || CONFIG_REGISTRY['ai.settings'].default.model,
    };
    try {
      const cfg = await this.config.get('ai.settings');
      if (!cfg) return defaults;
      return {
        ...defaults,
        ...cfg,
        model: cfg.model || defaults.model,
      };
    } catch {
      return defaults;
    }
  }

  private async getModel(): Promise<string> {
    const cfg = await this.getSettings();
    return cfg.model || process.env.COARENA_MODEL || 'gemini-3-8-flash';
  }

  /**
   * List available models from Coarena API.
   */
  async listModels(): Promise<CoarenaModel[]> {
    try {
      const res = await fetch(`${this.baseUrl}/models`, {
        signal: AbortSignal.timeout(30_000),
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
        },
      });
      if (!res.ok) {
        throw new Error(`Model provider returned status ${res.status}`);
      }
      const data = (await res.json()) as { data?: CoarenaModel[] };
      return data.data || [];
    } catch (e) {
      this.logger.error('Failed to list AI models');
      throw new ServiceUnavailableException('AI model service is unavailable. Please try again later.');
    }
  }

  /**
   * Call Coarena OpenAI-compatible chat completion.
   */
  async chatCompletion(params: {
    messages: { role: 'system' | 'user' | 'assistant'; content: string }[];
    model?: string;
    temperature?: number;
    maxTokens?: number;
    json?: boolean;
  }): Promise<string> {
    const cfg = await this.getSettings();
    if (!cfg.enabled) {
      throw new ForbiddenException('AI features are currently disabled');
    }
    const model = params.model || cfg.model || process.env.COARENA_MODEL || 'gemini-3-8-flash';
    const body: Record<string, unknown> = {
      model,
      messages: params.messages,
      temperature: params.temperature ?? cfg.temperature ?? 0.3,
      max_tokens: Math.min(params.maxTokens ?? cfg.maxTokens ?? 4096, cfg.maxTokens ?? 16384),
    };
    if (params.json) {
      body.response_format = { type: 'json_object' };
    }

    try {
      const res = await fetch(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        signal: AbortSignal.timeout(45_000),
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        this.logger.error(`AI provider returned status ${res.status}`);
        throw new ServiceUnavailableException('AI provider is unavailable');
      }

      const json = (await res.json()) as { choices?: { message?: { content?: string } }[] };
      const content = json.choices?.[0]?.message?.content;
      if (!content) {
        throw new Error('No content received from Coarena Model API');
      }
      return content;
    } catch (e) {
      this.logger.error('AI completion request failed');
      throw new ServiceUnavailableException('AI completion service is unavailable. Please try again later.');
    }
  }

  /**
   * Extract and parse JSON from model output safely.
   */
  private parseJsonFromOutput<T>(text: string): T {
    let cleaned = text.trim();
    // Remove markdown code fences if present
    if (cleaned.startsWith('```')) {
      cleaned = cleaned.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '').trim();
    }
    // If there's extra text around the JSON object or array, extract it
    const firstBrace = cleaned.indexOf('{');
    const firstBracket = cleaned.indexOf('[');
    if (firstBracket !== -1 && (firstBrace === -1 || firstBracket < firstBrace)) {
      const lastBracket = cleaned.lastIndexOf(']');
      if (lastBracket !== -1) {
        cleaned = cleaned.substring(firstBracket, lastBracket + 1);
      }
    } else if (firstBrace !== -1) {
      const lastBrace = cleaned.lastIndexOf('}');
      if (lastBrace !== -1) {
        cleaned = cleaned.substring(firstBrace, lastBrace + 1);
      }
    }

    try {
      return JSON.parse(cleaned) as T;
    } catch (e) {
      this.logger.warn('AI provider returned invalid JSON');
      throw new BadRequestException('Model output was not valid JSON. Please retry.');
    }
  }

  /**
   * Generate exam questions conforming to Testwise schema.
   */
  async generateQuestions(params: {
    examName?: string | null;
    subjectName: string;
    topicName?: string | null;
    classLevel?: number | null;
    difficulty?: 'EASY' | 'MEDIUM' | 'HARD';
    type?: 'MCQ_SINGLE' | 'MCQ_MULTI' | 'NUMERIC';
    count?: number;
    instructions?: string | null;
    language?: 'EN' | 'HI' | 'BOTH';
  }): Promise<GeneratedQuestionItem[]> {
    const count = Math.min(Math.max(params.count || 3, 1), 10);
    const difficulty = params.difficulty || 'MEDIUM';
    const type = params.type || 'MCQ_SINGLE';
    const lang = params.language || 'BOTH';

    const systemPrompt = `You are an expert exam question creator and curriculum specialist for Testwise.
You produce high-quality, scientifically accurate, standard exam questions for school curricula and competitive examinations in India (e.g. CBSE, ICSE, JEE, NEET, SSC, UPSC, Olympiads).
Rules:
1. Every question must be fully original, accurate, pedagogically sound, and unambiguous.
2. If language is BOTH or HI, provide accurate Hindi translations (both text and math/options) alongside English.
3. For MCQ questions, provide 4 distinct options (labeled A, B, C, D) with exactly one or more correct options indicated.
4. Provide step-by-step explanations for both English (solutionEn) and Hindi (solutionHi).
5. Always output strictly valid JSON conforming to the requested schema.`;

    const userPrompt = `Generate ${count} ${difficulty} level ${type} questions for:
- Subject: ${params.subjectName}
${params.topicName ? `- Topic: ${params.topicName}` : ''}
${params.examName ? `- Target Exam: ${params.examName}` : ''}
${params.classLevel ? `- Class/Grade Level: Class ${params.classLevel}` : ''}
- Language requirement: ${lang}
${params.instructions ? `- Additional guidelines: ${params.instructions}` : ''}

Output JSON format:
{
  "questions": [
    {
      "textEn": "Question text in English (supports LaTeX via $math$)",
      "textHi": "Question text in Hindi (optional/required for BOTH)",
      "type": "${type}",
      "difficulty": "${difficulty}",
      "options": [
        { "label": "A", "textEn": "Option A in English", "textHi": "Option A in Hindi" },
        { "label": "B", "textEn": "Option B in English", "textHi": "Option B in Hindi" },
        { "label": "C", "textEn": "Option C in English", "textHi": "Option C in Hindi" },
        { "label": "D", "textEn": "Option D in English", "textHi": "Option D in Hindi" }
      ],
      "correctLabels": ["A"],
      "correctNumeric": null,
      "solutionEn": "Comprehensive step-by-step solution in English",
      "solutionHi": "Comprehensive step-by-step solution in Hindi",
      "marks": 1,
      "negativeMarks": 0,
      "tags": ["${params.subjectName.toLowerCase()}", "${(params.topicName || 'practice').toLowerCase()}"]
    }
  ]
}`;

    const raw = await this.chatCompletion({
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      json: true,
      temperature: 0.2,
    });

    const parsed = this.parseJsonFromOutput<{ questions: GeneratedQuestionItem[] }>(raw);
    const questions = parsed.questions || [];

    // Sanitize and ensure defaults
    return questions.map((q) => {
      const resolvedType = (q.type as GeneratedQuestionItem['type']) || type;
      const isNumeric = resolvedType === 'NUMERIC';
      return {
        textEn: q.textEn,
        textHi: q.textHi || null,
        type: resolvedType,
        difficulty: (q.difficulty as GeneratedQuestionItem['difficulty']) || difficulty,
        options: isNumeric
          ? []
          : (q.options || []).map((o, idx) => ({
              label: (['A', 'B', 'C', 'D', 'E', 'F'][idx] as 'A' | 'B' | 'C' | 'D') || 'A',
              textEn: o.textEn || '',
              textHi: o.textHi || null,
            })),
        correctLabels: isNumeric ? [] : q.correctLabels || ['A'],
        correctNumeric: isNumeric ? q.correctNumeric ?? null : null,
        solutionEn: q.solutionEn || null,
        solutionHi: q.solutionHi || null,
        marks: q.marks ?? 1,
        negativeMarks: q.negativeMarks ?? 0,
        tags: Array.isArray(q.tags) ? q.tags : [],
      };
    });
  }

  /**
   * Enhance an existing question with Hindi translation, options, solution, and tags.
   */
  async enhanceQuestion(params: {
    textEn: string;
    subjectName?: string | null;
    topicName?: string | null;
    difficulty?: 'EASY' | 'MEDIUM' | 'HARD' | null;
  }): Promise<{
    textHi: string;
    options: { label: 'A' | 'B' | 'C' | 'D'; textEn: string; textHi: string }[];
    correctLabels: ('A' | 'B' | 'C' | 'D')[];
    solutionEn: string;
    solutionHi: string;
    tags: string[];
    difficulty: 'EASY' | 'MEDIUM' | 'HARD';
  }> {
    const systemPrompt = `You are an expert exam content editor for Testwise.
Given a draft question in English, your task is to:
1. Provide a natural and accurate Hindi translation (textHi).
2. Generate 4 plausible MCQ options (A, B, C, D) in English and Hindi, identifying the correct option(s).
3. Provide a clear, step-by-step pedagogical solution in both English (solutionEn) and Hindi (solutionHi).
4. Provide appropriate subject tags and recommend a difficulty rating (EASY, MEDIUM, or HARD).
Output strictly in JSON.`;

    const userPrompt = `Draft Question:
"${params.textEn}"
${params.subjectName ? `Subject: ${params.subjectName}` : ''}
${params.topicName ? `Topic: ${params.topicName}` : ''}
${params.difficulty ? `Difficulty: ${params.difficulty}` : ''}

Output JSON format:
{
  "textHi": "Natural Hindi translation",
  "difficulty": "${params.difficulty || 'MEDIUM'}",
  "options": [
    { "label": "A", "textEn": "Option A in English", "textHi": "Option A in Hindi" },
    { "label": "B", "textEn": "Option B in English", "textHi": "Option B in Hindi" },
    { "label": "C", "textEn": "Option C in English", "textHi": "Option C in Hindi" },
    { "label": "D", "textEn": "Option D in English", "textHi": "Option D in Hindi" }
  ],
  "correctLabels": ["A"],
  "solutionEn": "Step-by-step solution in English",
  "solutionHi": "Step-by-step solution in Hindi",
  "tags": ["relevant", "tags"]
}`;

    const raw = await this.chatCompletion({
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      json: true,
      temperature: 0.2,
    });

    return this.parseJsonFromOutput(raw);
  }

  /**
   * Explain a question to a student (Doubt Solver / Tutor).
   */
  async explainQuestion(params: {
    questionText: string;
    options?: { label: string; text: string }[];
    correctLabels: string[];
    officialSolution?: string | null;
    selectedLabel?: string | null;
    language?: 'EN' | 'HI';
  }): Promise<{
    explanation: string;
    isCorrect?: boolean;
    conceptKey: string;
    stepByStep: string[];
    commonMistake?: string;
  }> {
    const cfg = await this.getSettings();
    if (!cfg.enabled || !cfg.studentExplanationEnabled) {
      throw new ForbiddenException('AI question explanations are currently disabled');
    }
    const lang = params.language || 'EN';
    const isCorrect = params.selectedLabel ? params.correctLabels.includes(params.selectedLabel) : undefined;

    const systemPrompt = `You are Testwise AI, a friendly, encouraging, and clear exam tutor for students.
Your goal is to explain the problem clearly, teach the underlying concept, show why the correct answer is right, and explain why wrong options might have seemed tempting.
Respond in ${lang === 'HI' ? 'Hindi (or simple Hinglish if appropriate for technical terms)' : 'clear English'}.`;

    const userPrompt = `Question:
"${params.questionText}"

Options:
${(params.options || []).map((o) => `${o.label}: ${o.text}`).join('\n')}

Correct Option(s): ${params.correctLabels.join(', ')}
${params.officialSolution ? `Official Solution: ${params.officialSolution}` : ''}
${params.selectedLabel ? `Student Selected: Option ${params.selectedLabel} (${isCorrect ? 'Correct!' : 'Incorrect'})` : ''}

Output JSON format:
{
  "explanation": "A concise, encouraging summary of the solution",
  "conceptKey": "The core concept or formula being tested",
  "stepByStep": [
    "Step 1: ...",
    "Step 2: ...",
    "Step 3: ..."
  ],
  "commonMistake": "Why students often choose the wrong option or what trap was set"
}`;

    const raw = await this.chatCompletion({
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      json: true,
      temperature: 0.3,
    });

    const parsed = this.parseJsonFromOutput<{
      explanation: string;
      conceptKey: string;
      stepByStep: string[];
      commonMistake?: string;
    }>(raw);

    return {
      ...parsed,
      isCorrect,
    };
  }

  /**
   * Socratic practice hint without giving away the exact answer.
   */
  async generateHint(params: {
    questionText: string;
    options?: { label: string; text: string }[];
    language?: 'EN' | 'HI';
  }): Promise<{ hint: string; keyFormulaOrConcept?: string }> {
    const cfg = await this.getSettings();
    if (!cfg.enabled || !cfg.studentHintsEnabled) {
      throw new ForbiddenException('AI hints are currently disabled');
    }
    const lang = params.language || 'EN';

    const systemPrompt = `You are a Socratic coach in Testwise.
Provide a subtle hint that guides the student to think in the right direction without directly stating the correct option.
Keep it under 3 sentences. Language: ${lang === 'HI' ? 'Hindi' : 'English'}.
Output strictly JSON: { "hint": "...", "keyFormulaOrConcept": "..." }`;

    const userPrompt = `Question: "${params.questionText}"
Options: ${(params.options || []).map((o) => `${o.label}: ${o.text}`).join(', ')}`;

    const raw = await this.chatCompletion({
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      json: true,
      temperature: 0.4,
    });

    return this.parseJsonFromOutput(raw);
  }

  /**
   * Summarize proctoring risk events for an administrator reviewing an attempt.
   */
  async summarizeProctoringReview(params: {
    candidateName: string;
    flags: { type: string; severity: string; message?: string | null; count?: number }[];
    trustScore: number;
  }): Promise<{
    summary: string;
    riskAssessment: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
    keyObservations: string[];
    suggestedAction: string;
  }> {
    const systemPrompt = `You are an exam integrity auditor for Testwise.
Analyze the reported proctoring flags objectively. Avoid accusing students unfairly; distinguish between technical hiccups (e.g. momentary camera drop or background noise) vs deliberate dishonest patterns (e.g. repeated app switching, remote desktop, phone detection).
Output strictly JSON:
{
  "summary": "...",
  "riskAssessment": "LOW" | "MEDIUM" | "HIGH" | "CRITICAL",
  "keyObservations": ["..."],
  "suggestedAction": "..."
}`;

    const userPrompt = `Candidate: ${params.candidateName}
Current Trust Score: ${params.trustScore} / 100
Flags Reported:
${JSON.stringify(params.flags, null, 2)}`;

    const raw = await this.chatCompletion({
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      json: true,
      temperature: 0.2,
    });

    return this.parseJsonFromOutput(raw);
  }

  /**
   * Generates or provides a newcomer gamification walkthrough guide for a specific page.
   * Powered by Coarena AI with seamless bilingual fallback.
   */
  async generatePageGuide(page: string, language: 'EN' | 'HI' = 'EN'): Promise<{ title: string; subtitle: string; tips: string[] }> {
    const pageGuidesFallback: Record<string, { title: string; subtitle: string; tips: string[] }> = {
      home: {
        title: language === 'HI' ? 'होम गाइड: शुरुआत करें' : 'Home Guide: Getting Started',
        subtitle: language === 'HI' ? 'दैनिक मिशन पूरे करें, XP बढ़ाएं और अपनी परीक्षा में आगे रहें।' : 'Complete daily missions, climb XP levels and stay exam ready.',
        tips: language === 'HI'
          ? [
              'दैनिक स्ट्रीक: नियमित पढ़ाई करें और अपनी प्रगति देखें।',
              'दैनिक मिशन: हर दिन 3 आसान लक्ष्य पूरे करके 50+ XP अर्जित करें।',
              'वॉलेट: अपना कॉइन बैलेंस और लेन-देन का इतिहास देखें।',
            ]
          : [
              'Daily streaks: Build a regular study habit and track your progress.',
              'Daily Missions: Complete 3 fast learning goals every day for 50+ XP.',
              'Wallet: Review your coin balance and transaction history.',
            ],
      },
      practice: {
        title: language === 'HI' ? 'अभ्यास गाइड: टेस्ट सीरीज़' : 'Practice Guide: Test Series',
        subtitle: language === 'HI' ? 'वास्तविक परीक्षा-स्तरीय टेस्ट हल करें और विस्तृत समाधान देखें।' : 'Take exam-grade simulated papers with instant detailed solutions.',
        tips: language === 'HI'
          ? [
              'निःशुल्क झलक: किसी भी सीरीज़ का पहला टेस्ट बिना भुगतान किए आज़माएं।',
              'उन्नत फ़िल्टर: निःशुल्क, सशुल्क और मूल्य के अनुसार अपनी पसंद का टेस्ट खोजें।',
              'गहन विश्लेषण: टेस्ट सबमिट करने के तुरंत बाद अपने कमजोर विषय और सही समाधान देखें।',
            ]
          : [
              'Free Previews: Try sample tests in any series before buying.',
              'Smart Filters: Filter by Free, Paid, or Price range to find matching mocks.',
              'Detailed Analysis: Review full answer keys with explanations right after submission.',
            ],
      },
      arena: {
        title: language === 'HI' ? 'अखाड़ा गाइड: 1v1 मुकाबले और टूर्नामेंट' : 'Arena Guide: 1v1 Duels & Tournaments',
        subtitle: language === 'HI' ? 'असली छात्रों से लाइव मुकाबला करें और नकद पुरस्कार जीतें।' : 'Compete live against real students to win Elo ratings and cash prizes.',
        tips: language === 'HI'
          ? [
              '1v1 लाइव मुकाबला: 60 सेकंड में त्वरित प्रश्नों के उत्तर देकर अपनी रेटिंग बढ़ाएं।',
              'मेगा टूर्नामेंट: राज्य और राष्ट्रीय स्तर की प्रतियोगिताओं में भाग लेकर छात्रवृत्ति जीतें।',
              'प्रॉक्टरिंग नियम: निष्पक्ष खेल के लिए कैमरा और स्क्रीन सुरक्षा का पालन करें।',
            ]
          : [
              '1v1 Live Duels: Answer rapidly in 60s rounds to gain Elo rating & league prestige.',
              'Mega Tournaments: Compete state-wide and nationally for verified cash prize pools.',
              'Fair-Play Proctoring: Ensure undisturbed focus; app switching is monitored for integrity.',
            ],
      },
      wallet: {
        title: language === 'HI' ? 'वॉलेट गाइड: कॉइन और रिडेम्पशन' : 'Wallet Guide: Coins & Redemptions',
        subtitle: language === 'HI' ? 'अपने अर्जित कॉइन को सीधे UPI नकद या वाउचर में रिडीम करें।' : 'Cash out earned coins to UPI or redeem top brand vouchers.',
        tips: language === 'HI'
          ? [
              'अर्जित बनाम खरीदे कॉइन: केवल प्रतियोगिताओं और रेफ़रल से अर्जित कॉइन ही UPI नकद में निकाले जा सकते हैं।',
              '3-टियर रेफ़रल कमीशन: टियर A (3%), टियर B (2%), और टियर C (1%) निकासी कमीशन आपके वॉलेट में स्वतः जमा होता है।',
              'सुरक्षित पेआउट: अपनी UPI आईडी दर्ज करें और 24 घंटे में सीधा बैंक ट्रांसफर प्राप्त करें।',
            ]
          : [
              'Earned vs Purchased Coins: Only coins won from duels, tournaments & referrals can be cashed out to UPI.',
              '3-Tier Referral Commissions: Automatically receive 3%, 2%, or 1% cash commissions on network withdrawals.',
              'Secure Payouts: Enter your verified UPI VPA for direct bank payout processing.',
            ],
      },
    };

    const fallback = pageGuidesFallback[page] || pageGuidesFallback.home;

    try {
      const prompt = `You are Testwise AI Learning Guide. Provide 3 short, punchy, motivating gamification onboarding tips for the "${page}" page of Testwise app.
Language: ${language === 'HI' ? 'Hindi' : 'English'}.
Respond in strict JSON format:
{
  "title": "Short title",
  "subtitle": "One sentence subtitle",
  "tips": ["Tip 1", "Tip 2", "Tip 3"]
}`;

      const raw = await this.chatCompletion({
        messages: [
          { role: 'system', content: 'You are an educational gamification expert. Return only JSON.' },
          { role: 'user', content: prompt },
        ],
        json: true,
        temperature: 0.3,
        maxTokens: 400,
      });

      const parsed = this.parseJsonFromOutput<{ title?: string; subtitle?: string; tips?: string[] }>(raw);
      if (parsed.title && Array.isArray(parsed.tips) && parsed.tips.length > 0) {
        return {
          title: parsed.title,
          subtitle: parsed.subtitle || fallback.subtitle,
          tips: parsed.tips,
        };
      }
    } catch {
      // Graceful fallback
    }
    return fallback;
  }
}

