import { AuditService } from '../src/common/audit.service';
import { PrismaService } from '../src/common/prisma.service';
import { StorageService } from '../src/common/storage.service';
import { ImportJobsService } from '../src/questions/import-jobs.service';

for (const envPath of ['.env', 'apps/api/.env']) {
  try {
    process.loadEnvFile(envPath);
    break;
  } catch {
    /* ignore missing env file */
  }
}

interface ParsedCliArgs {
  command: string;
  source: string;
  jobId?: string;
  batchSize: number;
  limit?: number;
  dryRun: boolean;
  stage: boolean;
  includeHeld: boolean;
  apply: boolean;
}

function parseCliArgs(argv: string[]): ParsedCliArgs {
  const tokens = argv.filter((t) => t !== '--');
  const command = tokens[0] && !tokens[0].startsWith('--') ? tokens[0] : 'help';
  const flags = new Map<string, string | boolean>();

  for (let i = command === 'help' ? 0 : 1; i < tokens.length; i++) {
    const tok = tokens[i];
    if (!tok.startsWith('--')) continue;
    const eqIdx = tok.indexOf('=');
    if (eqIdx !== -1) {
      flags.set(tok.slice(2, eqIdx), tok.slice(eqIdx + 1));
    } else {
      const key = tok.slice(2);
      const next = tokens[i + 1];
      if (next && !next.startsWith('--')) {
        flags.set(key, next);
        i++;
      } else {
        flags.set(key, true);
      }
    }
  }

  const numFlag = (key: string): number | undefined => {
    const v = flags.get(key);
    if (typeof v !== 'string') return undefined;
    const n = Number(v);
    if (!Number.isInteger(n) || n <= 0) {
      throw new Error(`Invalid positive integer for --${key}: ${v}`);
    }
    return n;
  };

  return {
    command,
    source: typeof flags.get('source') === 'string' ? (flags.get('source') as string) : 'data/question-bank-v5',
    jobId: typeof flags.get('job-id') === 'string' ? (flags.get('job-id') as string) : undefined,
    batchSize: Math.min(1000, Math.max(1, numFlag('batch-size') ?? 500)),
    limit: numFlag('limit'),
    dryRun: flags.get('dry-run') === true,
    stage: flags.get('stage') === true,
    includeHeld: flags.get('include-held') === true,
    apply: flags.get('apply') === true,
  };
}

function printUsage() {
  console.log(`Testwise Question Bank CLI

Usage:
  questions-cli.ts inventory --source data/question-bank-v5
  questions-cli.ts validate  --source data/question-bank-v5 [--limit N] [--stage] [--include-held]
  questions-cli.ts classify  --source data/question-bank-v5 [--apply]
  questions-cli.ts import    --source data/question-bank-v5 [--dry-run] [--batch-size 500] [--limit N] [--include-held]
  questions-cli.ts resume    --job-id JOB_ID [--batch-size 500] [--limit N] [--include-held]
  questions-cli.ts verify    --source data/question-bank-v5 [--job-id JOB_ID]
  questions-cli.ts rollback  --job-id JOB_ID`);
}

async function main() {
  const args = parseCliArgs(process.argv.slice(2));
  if (args.command === 'help' || args.command === '--help') {
    printUsage();
    return;
  }

  const prisma = new PrismaService();
  const audit = new AuditService(prisma);
  const storage = new StorageService();
  const service = new ImportJobsService(prisma, audit, storage);

  const readOnlyCmd =
    args.command === 'inventory' ||
    (args.command === 'validate' && !args.stage) ||
    (args.command === 'import' && args.dryRun);

  let dbConnected = false;
  try {
    await prisma.$connect();
    dbConnected = true;
  } catch (err) {
    if (!readOnlyCmd) throw err;
  }

  try {
    switch (args.command) {
      case 'inventory': {
        const res = await service.inventory(args.source);
        console.log(JSON.stringify({ ok: true, dbConnected, ...res }, null, 2));
        if (res.images.missingFiles > 0 || res.images.sha256Mismatches > 0 || res.questions.malformedLines > 0) {
          process.exitCode = 1;
        }
        break;
      }

      case 'validate': {
        const dryRun = args.stage ? false : true;
        const res = await service.validateAndStage(args.source, {
          dryRun,
          includeHeld: args.includeHeld,
          limit: args.limit,
          batchSize: args.batchSize,
        });
        console.log(JSON.stringify(res, null, 2));
        if (res.failedCount > 0 && res.validReadyCount === 0) {
          process.exitCode = 1;
        }
        break;
      }

      case 'classify': {
        const res = await service.classifyReport(args.source, { apply: args.apply });
        console.log(JSON.stringify(res, null, 2));
        break;
      }

      case 'import': {
        if (args.dryRun) {
          const res = await service.validateAndStage(args.source, {
            dryRun: true,
            includeHeld: args.includeHeld,
            limit: args.limit,
            batchSize: args.batchSize,
          });
          console.log(JSON.stringify(res, null, 2));
          if (res.failedCount > 0 && res.validReadyCount === 0) {
            process.exitCode = 1;
          }
          break;
        }

        const staged = await service.validateAndStage(args.source, {
          dryRun: false,
          includeHeld: args.includeHeld,
          limit: args.limit,
          batchSize: args.batchSize,
        });
        if (!staged.jobId) {
          throw new Error('Failed to create ImportJob during staging');
        }
        const committed = await service.commitJob(staged.jobId, {
          batchSize: args.batchSize,
          includeHeld: args.includeHeld,
          limit: args.limit,
        });
        console.log(JSON.stringify({ staged, committed }, null, 2));
        break;
      }

      case 'resume': {
        if (!args.jobId) {
          throw new Error('Missing required --job-id JOB_ID for resume');
        }
        const resumed = await service.resumeJob(args.jobId, {
          batchSize: args.batchSize,
          includeHeld: args.includeHeld,
          limit: args.limit,
        });
        console.log(JSON.stringify(resumed, null, 2));
        break;
      }

      case 'verify': {
        const verified = await service.verify(args.source, args.jobId);
        console.log(JSON.stringify(verified, null, 2));
        if (!verified.ok) process.exitCode = 1;
        break;
      }

      case 'rollback': {
        if (!args.jobId) {
          throw new Error('Missing required --job-id JOB_ID for rollback');
        }
        const rolled = await service.rollbackJob(args.jobId);
        console.log(JSON.stringify(rolled, null, 2));
        break;
      }

      default:
        printUsage();
        throw new Error(`Unknown command: ${args.command}`);
    }
  } finally {
    if (dbConnected) {
      await prisma.$disconnect();
    }
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
