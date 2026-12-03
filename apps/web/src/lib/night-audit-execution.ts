export type NightAuditExecutionPhase =
  | 'STARTING'
  | 'IN_PROGRESS'
  | 'POSTING'
  | 'FINALIZING'
  | 'COMPLETED'
  | 'COMPLETED_WITH_EXCEPTIONS'
  | 'FAILED';

export interface NightAuditExecutionResult {
  status: 'COMPLETED' | 'COMPLETED_WITH_EXCEPTIONS';
  completedWithExceptions: boolean;
  roomChargesPosted: number;
  tasksCreated: number;
  errors: number;
  businessDate: string;
  notes?: string | null;
}

interface ApiEnvelope<T = Record<string, unknown>> {
  success?: boolean;
  data?: T;
  error?: {
    code?: string;
    message?: string;
  };
}

interface ExecuteResponsePayload {
  accepted?: boolean;
  message?: string;
  propertyId?: string;
  businessDate?: string;
  acceptedAt?: string;
  roomChargesPosted?: number;
  tasksCreated?: number;
  errors?: number;
  completedWithExceptions?: boolean;
}

interface ProgressResponsePayload {
  propertyId: string;
  businessDate: string | null;
  currentPropertyBusinessDate: string | null;
  propertyAuditStatus: string | null;
  auditState: string;
  activeAudit: {
    id: string;
    status: string;
    businessDate: string | null;
  } | null;
  run: {
    id: string;
    businessDate: string | null;
    status: string;
    completedWithExceptions: boolean;
    startedAt: string | null;
    completedAt: string | null;
    updatedAt: string | null;
    runReference: string | null;
    roomChargesPosted: number;
    tasksCreated: number;
    tasksSkipped: number;
    errors: number;
    notes: string | null;
  } | null;
}

class TerminalExecutionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TerminalExecutionError';
  }
}

export async function parseNightAuditApiJson<T>(
  response: Response,
  context: string,
): Promise<ApiEnvelope<T>> {
  const raw = await response.text();
  try {
    return (raw ? JSON.parse(raw) : {}) as ApiEnvelope<T>;
  } catch {
    const contentType = response.headers.get('content-type') || 'unknown content type';
    const preview = raw.replace(/\s+/g, ' ').trim().slice(0, 120);
    throw new Error(
      `${context} returned an invalid response (HTTP ${response.status}, ${contentType}).` +
        (preview ? ` ${preview}` : ' Please retry.'),
    );
  }
}

function waitWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(new DOMException('Aborted', 'AbortError'));
  }
  return new Promise((resolve, reject) => {
    const timer = globalThis.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      globalThis.clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export interface ExecuteAndPollOptions {
  propertyId: string;
  expectedBusinessDate?: string;
  signal?: AbortSignal;
  onPhaseChange?: (phase: NightAuditExecutionPhase) => void;
  initialDelayMs?: number;
  pollIntervalMs?: number;
  timeoutMs?: number;
}

/**
 * Initiates Night Audit execution and keeps polling the lightweight `/progress`
 * endpoint sequentially until the background run settles in PostgreSQL.
 */
export async function executeAndPollNightAudit({
  propertyId,
  expectedBusinessDate,
  signal,
  onPhaseChange,
  initialDelayMs = 1500,
  pollIntervalMs = 2500,
  timeoutMs = 600_000,
}: ExecuteAndPollOptions): Promise<NightAuditExecutionResult> {
  onPhaseChange?.('STARTING');

  const res = await fetch('/api/v1/night-audit/execute', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ propertyId }),
    signal,
  });

  const json = await parseNightAuditApiJson<ExecuteResponsePayload>(
    res,
    'Night Audit execution service',
  );
  if (!res.ok) {
    throw new Error(json.error?.message || 'Audit execution failed');
  }

  const payload = json.data ?? {};
  const targetBusinessDate = payload.businessDate || expectedBusinessDate || '';

  // Support synchronous 200 completion if ever returned by the server
  if (res.status !== 202 && !payload.accepted) {
    const completedWithExceptions = Boolean(
      payload.completedWithExceptions || (payload.errors ?? 0) > 0,
    );
    const status = completedWithExceptions ? 'COMPLETED_WITH_EXCEPTIONS' : 'COMPLETED';
    onPhaseChange?.(status);
    return {
      status,
      completedWithExceptions,
      roomChargesPosted: Number(payload.roomChargesPosted ?? 0),
      tasksCreated: Number(payload.tasksCreated ?? 0),
      errors: Number(payload.errors ?? 0),
      businessDate: targetBusinessDate,
    };
  }

  onPhaseChange?.('IN_PROGRESS');

  const acceptedAtMs = payload.acceptedAt ? Date.parse(payload.acceptedAt) : NaN;
  const startedPollingAt = Date.now();
  let sawActivePhase = false;
  let pollAttempt = 0;
  let consecutiveErrors = 0;

  await waitWithSignal(initialDelayMs, signal);

  while (Date.now() - startedPollingAt < timeoutMs) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    pollAttempt += 1;
    const query = new URLSearchParams({ propertyId });
    if (targetBusinessDate) query.set('businessDate', targetBusinessDate);

    try {
      const progressRes = await fetch(`/api/v1/night-audit/progress?${query.toString()}`, {
        cache: 'no-store',
        signal,
      });
      const progressJson = await parseNightAuditApiJson<ProgressResponsePayload>(
        progressRes,
        'Night Audit progress service',
      );

      if (!progressRes.ok) {
        if (progressRes.status === 401 || progressRes.status === 403 || progressRes.status === 404) {
          throw new TerminalExecutionError(
            progressJson.error?.message || 'Unable to monitor Night Audit progress.',
          );
        }
        throw new Error(progressJson.error?.message || `Progress check returned ${progressRes.status}`);
      }

      consecutiveErrors = 0;
      const progress = progressJson.data;
      const run = progress?.run;

      if (run?.status === 'IN_PROGRESS' || run?.status === 'POSTING' || progress?.activeAudit) {
        sawActivePhase = true;
      }

      if (run?.status === 'POSTING') {
        onPhaseChange?.('POSTING');
      } else if (run?.status === 'IN_PROGRESS' || progress?.activeAudit) {
        onPhaseChange?.('IN_PROGRESS');
      }

      if (run?.status === 'COMPLETED' || run?.status === 'COMPLETED_WITH_EXCEPTIONS') {
        const finalStatus = run.completedWithExceptions
          ? 'COMPLETED_WITH_EXCEPTIONS'
          : 'COMPLETED';
        onPhaseChange?.(finalStatus);
        return {
          status: finalStatus,
          completedWithExceptions: Boolean(run.completedWithExceptions),
          roomChargesPosted: Number(run.roomChargesPosted ?? 0),
          tasksCreated: Number(run.tasksCreated ?? 0),
          errors: Number(run.errors ?? 0),
          businessDate: run.businessDate || targetBusinessDate,
          notes: run.notes ?? null,
        };
      }

      if (run?.status === 'FAILED') {
        const runUpdatedAtMs = run.updatedAt ? Date.parse(run.updatedAt) : NaN;
        const isPotentiallyStaleRetryRecord =
          !sawActivePhase &&
          pollAttempt <= 4 &&
          Number.isFinite(acceptedAtMs) &&
          Number.isFinite(runUpdatedAtMs) &&
          runUpdatedAtMs < acceptedAtMs - 2000;

        if (!isPotentiallyStaleRetryRecord) {
          onPhaseChange?.('FAILED');
          throw new TerminalExecutionError(
            run.notes || 'The Night Audit encountered a critical error during processing.',
          );
        }
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      if (err instanceof TerminalExecutionError) {
        throw new Error(err.message);
      }
      // Transient network / gateway error during polling — retry up to 5 times
      consecutiveErrors += 1;
      if (consecutiveErrors >= 5) {
        throw err instanceof Error
          ? err
          : new Error('Lost connection while monitoring Night Audit progress.');
      }
    }

    await waitWithSignal(pollIntervalMs, signal);
  }

  throw new Error(
    'Night Audit execution is still processing on the server. Please check the Audit Dashboard status shortly.',
  );
}
