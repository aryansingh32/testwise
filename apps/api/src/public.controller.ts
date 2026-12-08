import { Controller, Get, Headers, HttpCode, Param, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { PaymentsService } from './payments/payments.service';
import { ResultsService } from './results/results.service';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

@Controller()
export class PublicController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly results: ResultsService,
  ) {}

  /** Gateway webhooks. Signature is verified against the raw body. */
  @Post('v1/payments/webhooks/:provider')
  @HttpCode(200)
  webhook(@Param('provider') provider: string, @Req() req: Request & { rawBody?: Buffer }, @Headers() headers: Record<string, string>) {
    return this.payments.handleWebhook(provider, req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {})), headers);
  }

  /** Razorpay sends the payer here after paying. The in-app payment page closes itself on this URL; in a browser it is a plain thank-you. */
  @Get('payment-return')
  paymentReturn(@Res() res: Response) {
    res.type('html').send('<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Payment</title></head><body style="font-family:system-ui,sans-serif;text-align:center;padding:48px 16px"><h2>Thanks!</h2><p>Your payment is being confirmed. You can go back to the TestWise app.</p></body></html>');
  }

  /** Public referral invite landing page with deep link into the Testwise app. */
  @Get('join')
  joinPage(@Query('ref') ref: string | undefined, @Res() res: Response) {
    const trimmed = (ref ?? '').trim();
    const code = /^[A-Z0-9]{2,20}$/i.test(trimmed) ? trimmed.toUpperCase() : '';
    const deepLink = code ? `testwise://join?ref=${code}` : 'testwise://join';
    res.type('html').send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${code ? `Join Testwise · Code ${esc(code)}` : 'Join Testwise'}</title>
<style>body{font-family:system-ui,-apple-system,sans-serif;margin:0;background:#050A1A;color:#fff;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px 16px}
.card{max-width:460px;width:100%;background:#0F1B3D;border:1px solid #ffffff1a;border-radius:18px;padding:28px 24px;text-align:center;box-shadow:0 20px 50px #00000066}
.brand{color:#F59E0B;font-weight:800;font-size:18px;letter-spacing:.02em;margin:0 0 8px}
h1{font-size:22px;margin:0 0 10px}
p{color:#cbd5e1;font-size:14px;line-height:1.5;margin:0 0 12px}
.code-box{margin:18px auto;padding:14px 16px;border-radius:12px;background:#050A1A;border:1px dashed #F59E0B80;display:inline-block}
.code-label{display:block;font-size:11px;text-transform:uppercase;letter-spacing:.08em;color:#94a3b8;margin-bottom:4px}
.code-val{font-family:ui-monospace,monospace;font-size:24px;font-weight:800;letter-spacing:.12em;color:#F59E0B}
.btn{display:inline-block;margin-top:12px;padding:14px 24px;border-radius:12px;background:#F59E0B;color:#111827;font-weight:800;font-size:15px;text-decoration:none}
.sub{margin-top:14px;font-size:12px;color:#94a3b8}</style></head><body><main class="card">
<p class="brand">Testwise</p>
<h1>You’re invited to Testwise!</h1>
<p>Practice mock tests, compete in 1v1 duels, and win rewards together.</p>
<p lang="hi">टेस्टवाइज़ पर मॉक टेस्ट, 1v1 मुकाबलों और पुरस्कारों में शामिल हों।</p>
${code ? `<div class="code-box"><span class="code-label">Invite Code / रेफ़रल कोड</span><span class="code-val">${esc(code)}</span></div>` : '<p>Open the Testwise app to get started.</p>'}
<div><a class="btn" href="${esc(deepLink)}">Open in Testwise</a></div>
<p class="sub">${code ? `Tap the button above or enter code <strong>${esc(code)}</strong> inside the app · ऐप में कोड <strong>${esc(code)}</strong> दर्ज करें।` : 'Testwise में खोलने के लिए ऊपर दिए बटन पर टैप करें।'}</p>
</main></body></html>`);
  }

  @Get('v1/results/verify/:code')
  verifyJson(@Param('code') code: string) {
    return this.results.verify(code);
  }

  /** Public, shareable verification page for official results. */
  @Get('verify/:code')
  async verifyPage(@Param('code') code: string, @Res() res: Response) {
    try {
      const v = await this.results.verify(code);
      const rows = v.entries
        .map((e) => `<tr><td>${esc(e.rank)}</td><td>${esc(e.name)}</td><td>${esc(e.score)}</td><td>${esc(e.accuracy)}%</td><td>${esc(e.reward ?? '—')}</td></tr>`)
        .join('');
      res.type('html').send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(v.tournament)} · Verified results</title>
<style>body{font-family:system-ui,sans-serif;margin:0;background:#050A1A;color:#fff}main{max-width:720px;margin:auto;padding:24px 16px}
.badge{display:inline-block;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:700;background:${v.status === 'FINAL' ? '#10B981' : '#F59E0B'};color:#111}
table{width:100%;border-collapse:collapse;margin-top:16px;background:#0F1B3D;border-radius:12px;overflow:hidden}th,td{padding:10px;text-align:left;font-size:14px;border-bottom:1px solid #ffffff14}th{color:#ffffffa0;font-size:12px;text-transform:uppercase}
small{color:#ffffff80}</style></head><body><main>
<p style="color:#F59E0B;font-weight:800">Testwise</p><h1>${esc(v.tournament)}</h1>
<span class="badge">${v.status === 'FINAL' ? 'OFFICIAL RESULT' : esc(v.status)}</span>
<p><small>Version ${esc(v.version)} · published ${esc(new Date(v.publishedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }))} IST · code ${esc(code)}</small></p>
<table><thead><tr><th>Rank</th><th>Student</th><th>Score</th><th>Accuracy</th><th>Reward</th></tr></thead><tbody>${rows}</tbody></table>
<p><small>This page is generated from Testwise's official result records. Names of students under 18 are shortened for privacy.</small></p>
</main></body></html>`);
    } catch {
      res.status(404).type('html').send('<!doctype html><title>Not found</title><p style="font-family:sans-serif">No result found for this verification code.</p>');
    }
  }
}
